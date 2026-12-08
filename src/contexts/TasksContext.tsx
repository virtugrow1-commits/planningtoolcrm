import { createStableContext } from '@/lib/stableContext';
import { useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { pushToGHL } from '@/lib/ghlSync';
import { Task } from '@/types/task';
import { useToast } from '@/hooks/use-toast';
import { fetchAllRows, debounce } from '@/lib/fetchAllRows';
import { htmlToPlainText } from '@/lib/htmlToPlainText';


interface TasksContextType {
  tasks: Task[];
  loading: boolean;
  /** False while only open + recent tasks are loaded. */
  allLoaded: boolean;
  /** Loads the complete task archive (older completed tasks). */
  loadAllTasks: () => Promise<void>;
  addTask: (task: Omit<Task, 'id' | 'createdAt'>) => Promise<void>;
  updateTask: (task: Task) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  deleteTasks: (ids: string[]) => Promise<void>;
  refetch: () => Promise<void>;
}

const TasksContext = createStableContext<TasksContextType | null>('TasksContext', null);

export function TasksProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [allLoaded, setAllLoaded] = useState(false);
  const allLoadedRef = useRef(false);
  const { user } = useAuth();
  const { toast } = useToast();


  const fetchTasks = useCallback(async () => {
    if (!user) return;
    // Default: open tasks + everything from the last 90 days. The full archive
    // (2800+ completed tasks) is only loaded on demand via loadAllTasks().
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const { rows: allRows, error } = await fetchAllRows({
      table: 'tasks',
      columns: 'id, title, description, status, priority, due_date, due_time, assigned_to, company_id, contact_id, inquiry_id, booking_id, ghl_task_id, completed_at, local_status_changed_at, created_at',
      orderBy: 'created_at',
      ascending: false,
      or: allLoadedRef.current
        ? undefined
        : `status.eq.open,completed_at.gte.${cutoff},created_at.gte.${cutoff}`,
    });

    if (error) {
      toast({ title: 'Fout bij laden taken', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }


    setTasks(allRows.map((t: any) => ({
        id: t.id,
        title: t.title,
        description: htmlToPlainText(t.description) || undefined,
        status: t.status as Task['status'],
        priority: t.priority as Task['priority'],
        dueDate: t.due_date || undefined,
        dueTime: t.due_time ? String(t.due_time).slice(0, 5) : undefined,
        assignedTo: t.assigned_to || undefined,
        companyId: t.company_id || undefined,
        contactId: t.contact_id || undefined,
        inquiryId: t.inquiry_id || undefined,
        bookingId: t.booking_id || undefined,
        ghlTaskId: t.ghl_task_id || undefined,
        completedAt: t.completed_at || undefined,
        localStatusChangedAt: t.local_status_changed_at || undefined,
        createdAt: t.created_at?.split('T')[0],
      })));
    setLoading(false);
  }, [user, toast]);

  const loadAllTasks = useCallback(async () => {
    if (allLoadedRef.current) return;
    allLoadedRef.current = true;
    setAllLoaded(true);
    await fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    if (!user) return;
    const debouncedRefetch = debounce(() => { fetchTasks(); }, 400);
    const channel = supabase
      .channel('tasks-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        debouncedRefetch();
      })
      .subscribe();
    return () => { debouncedRefetch.cancel(); supabase.removeChannel(channel); };
  }, [user, fetchTasks]);


  const addTask = useCallback(async (task: Omit<Task, 'id' | 'createdAt'>) => {
    if (!user) return;
    const { data, error } = await (supabase as any).from('tasks').insert({
      user_id: user.id,
      title: task.title,
      description: htmlToPlainText(task.description) || null,
      status: task.status,
      priority: task.priority,
      due_date: task.dueDate || null,
      due_time: task.dueTime || null,
      assigned_to: task.assignedTo || null,
      company_id: task.companyId || null,
      contact_id: task.contactId || null,
      inquiry_id: task.inquiryId || null,
      booking_id: task.bookingId || null,
      ghl_task_id: task.ghlTaskId || null,
      completed_at: task.status === 'completed' ? new Date().toISOString() : null,
    }).select().single();
    if (error) {
      toast({ title: 'Fout bij aanmaken taak', description: error.message, variant: 'destructive' });
      return;
    }
    if (data) {
      const syncResult = await pushToGHL('push-task', { task: data }, {
        entityType: 'task', entityId: data.id, actionType: 'create',
      });
      if (syncResult.outcome === 'queued' || syncResult.outcome === 'error') {
        toast({ title: 'Taak opgeslagen, synchronisatie volgt later', description: syncResult.error });
      }
    }
  }, [user, toast]);

  const updateTask = useCallback(async (task: Task) => {
    const previousTask = tasks.find(existingTask => existingTask.id === task.id);
    const statusChangedLocally = previousTask?.status !== task.status;
    const localStatusChangedAt = statusChangedLocally
      ? new Date().toISOString()
      : (task.localStatusChangedAt || null);
    // Persist the local decision first. This closes the race where an automatic
    // pull could restore the old external status before the protection marker existed.
    const completedAt = task.status === 'completed'
      ? (task.completedAt || new Date().toISOString())
      : null;
    const { data, error } = await (supabase as any).from('tasks').update({
      title: task.title,
      description: htmlToPlainText(task.description) || null,
      status: task.status,
      priority: task.priority,
      due_date: task.dueDate || null,
      due_time: task.dueTime || null,
      assigned_to: task.assignedTo || null,
      company_id: task.companyId || null,
      contact_id: task.contactId || null,
      inquiry_id: task.inquiryId || null,
      booking_id: task.bookingId || null,
      ghl_task_id: task.ghlTaskId || null,
      completed_at: completedAt,
      local_status_changed_at: localStatusChangedAt,
    }).eq('id', task.id).select().single();
    if (error) {
      toast({ title: 'Fout bij bijwerken taak', description: error.message, variant: 'destructive' });
      return;
    }
    if (data) {
      const syncResult = await pushToGHL('push-task', { task: data }, {
        entityType: 'task', entityId: data.id, actionType: task.ghlTaskId ? 'update' : 'create',
      });
      if (syncResult.outcome === 'queued' || syncResult.outcome === 'error') {
        toast({ title: 'Wijziging opgeslagen, synchronisatie volgt later', description: syncResult.error });
      }
    }
  }, [tasks, toast]);

  const deleteTask = useCallback(async (id: string) => {
    const { data: existing } = await (supabase as any).from('tasks').select('ghl_task_id, contact_id').eq('id', id).single();
    // GHL first: delete from GHL before local DB
    if (existing?.ghl_task_id) {
      const syncResult = await pushToGHL('delete-task', { ghl_task_id: existing.ghl_task_id, contact_id: existing.contact_id }, {
        entityType: 'task', entityId: id, actionType: 'delete',
      });
      if (syncResult.outcome === 'queued' || syncResult.outcome === 'error') {
        toast({ title: 'Taak lokaal verwijderd, externe verwijdering volgt later', description: syncResult.error });
      }
    }
    const { error } = await (supabase as any).from('tasks').delete().eq('id', id);
    if (error) {
      toast({ title: 'Fout bij verwijderen taak', description: error.message, variant: 'destructive' });
    }
  }, [toast]);

  const deleteTasks = useCallback(async (ids: string[]) => {
    for (const id of ids) {
      await deleteTask(id);
    }
  }, [deleteTask]);

  return (
    <TasksContext.Provider value={{ tasks, loading, allLoaded, loadAllTasks, addTask, updateTask, deleteTask, deleteTasks, refetch: fetchTasks }}>
      {children}
    </TasksContext.Provider>
  );
}

export function useTasksContext() {
  const ctx = useContext(TasksContext);
  if (!ctx) throw new Error('useTasksContext must be used within TasksProvider');
  return ctx;
}
