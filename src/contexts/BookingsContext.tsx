// BookingsContext - centralized booking management with conflict detection + combined room logic
import { createStableContext } from '@/lib/stableContext';
import { useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { Booking, RoomName } from '@/types/crm';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useRoomConflicts } from '@/hooks/useRoomConflicts';
import { useToast } from '@/hooks/use-toast';
import { fetchAllRows, debounce } from '@/lib/fetchAllRows';
import { pushToGHL } from '@/lib/ghlSync';


export interface BookingConflict {
  booking: Booking;
}

interface BookingsContextType {
  bookings: Booking[];
  loading: boolean;
  addBooking: (booking: Omit<Booking, 'id'>) => Promise<{ success: boolean; conflicts?: Booking[] }>;
  addBookings: (bookings: Omit<Booking, 'id'>[]) => Promise<{ success: boolean; conflicts?: Booking[] }>;
  updateBooking: (booking: Booking) => Promise<{ success: boolean; conflicts?: Booking[] }>;
  deleteBooking: (id: string) => Promise<void>;
  refetch: () => Promise<void>;
  checkConflicts: (date: string, room: RoomName, startMin: number, endMin: number, excludeId?: string, newStatus?: string) => Booking[];
}

const BookingsContext = createStableContext<BookingsContextType | null>('BookingsContext', null);

export function BookingsProvider({ children }: { children: ReactNode }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const { toast } = useToast();
  const { getConflictRooms } = useRoomConflicts();

  const fetchBookings = useCallback(async () => {
    if (!user) return;
    const { rows: allData, error } = await fetchAllRows({
      table: 'bookings',
      columns: 'id, reservation_number, room_name, date, start_hour, start_minute, end_hour, end_minute, title, contact_name, contact_id, company_id, inquiry_id, status, status_reason, option_expires_at, notes, guest_count, room_setup, requirements, preparation_status, assigned_to, ghl_event_id',
      orderBy: 'date',
    });
    if (error) {
      toast({ title: 'Fout bij laden boekingen', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }
    setBookings(allData.map((b) => ({

      id: b.id,
      reservationNumber: (b as any).reservation_number ? (b as any).reservation_number.replace(/^RES-/, '#') : undefined,
      roomName: b.room_name as RoomName,
      date: b.date,
      startHour: b.start_hour,
      startMinute: b.start_minute ?? 0,
      endHour: b.end_hour,
      endMinute: b.end_minute ?? 0,
      title: b.title,
      contactName: b.contact_name,
      contactId: b.contact_id || undefined,
      companyId: (b as any).company_id || undefined,
      inquiryId: (b as any).inquiry_id || undefined,
      status: b.status as Booking['status'],
      statusReason: (b as any).status_reason || undefined,
      optionExpiresAt: (b as any).option_expires_at || undefined,
      notes: b.notes || undefined,
      guestCount: (b as any).guest_count ?? 0,
      roomSetup: (b as any).room_setup || undefined,
      requirements: (b as any).requirements || undefined,
      preparationStatus: (b as any).preparation_status || 'pending',
      assignedTo: (b as any).assigned_to || undefined,
      ghlEventId: (b as any).ghl_event_id || undefined,
    })));
    setLoading(false);
  }, [user, toast]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  useEffect(() => {
    if (!user) return;
    const debouncedRefetch = debounce(() => { fetchBookings(); }, 400);
    const channel = supabase
      .channel('bookings-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => {
        debouncedRefetch();
      })
      .subscribe();
    return () => { debouncedRefetch.cancel(); supabase.removeChannel(channel); };
  }, [user, fetchBookings]);


  // Check conflicts including combined room rules
  // Options may overlap with other options; confirmed bookings block everything
  const checkConflicts = useCallback((date: string, room: RoomName, startMin: number, endMin: number, excludeId?: string, newStatus?: string): Booking[] => {
    const roomsToCheck = getConflictRooms(room);
    return bookings.filter((b) => {
      if (b.id === excludeId) return false;
      if (b.date !== date) return false;
      // Cancelled and expired reservations no longer occupy the slot
      if (b.status === 'cancelled' || b.status === 'expired') return false;
      if (!roomsToCheck.includes(b.roomName)) return false;
      const bStart = b.startHour * 60 + (b.startMinute || 0);
      const bEnd = b.endHour * 60 + (b.endMinute || 0);
      if (startMin >= bEnd || endMin <= bStart) return false;
      // Both are options → no conflict
      if (newStatus === 'option' && b.status === 'option') return false;
      return true;
    });
  }, [bookings, getConflictRooms]);

  // Server-side conflict check including combined room rules
  const serverConflictCheck = useCallback(async (
    date: string, roomName: string, startMin: number, endMin: number, excludeId?: string, newStatus?: string
  ): Promise<Booking[]> => {
    const roomsToCheck = getConflictRooms(roomName);
    const { data: dbConflicts } = await supabase
      .from('bookings')
      .select('id, room_name, date, start_hour, start_minute, end_hour, end_minute, title, contact_name, status')
      .eq('date', date)
      .in('room_name', roomsToCheck);
    return (dbConflicts || []).filter((b: any) => {
      if (excludeId && b.id === excludeId) return false;
      if (b.status === 'cancelled' || b.status === 'expired') return false;
      const bStart = b.start_hour * 60 + (b.start_minute ?? 0);
      const bEnd = b.end_hour * 60 + (b.end_minute ?? 0);
      if (startMin >= bEnd || endMin <= bStart) return false;
      // Both are options → no conflict
      if (newStatus === 'option' && b.status === 'option') return false;
      return true;
    }).map((sc: any) => ({
      id: sc.id,
      roomName: sc.room_name as RoomName,
      date: sc.date,
      startHour: sc.start_hour,
      startMinute: sc.start_minute ?? 0,
      endHour: sc.end_hour,
      endMinute: sc.end_minute ?? 0,
      title: sc.title || '',
      contactName: sc.contact_name || '',
      status: sc.status as Booking['status'],
    }));
  }, [getConflictRooms]);

  // Log sync action
  const logSync = useCallback(async (
    action: string, entityId: string | null, details: any, status: 'success' | 'error' | 'conflict'
  ) => {
    if (!user) return;
    try {
      await supabase.from('sync_log').insert({
        user_id: user.id,
        entity_type: 'booking',
        entity_id: entityId,
        action,
        details,
        status,
      } as any);
    } catch (_) { /* intentional */ }
  }, [user]);

  // Push a booking row to GHL. pushToGHL awaits the edge function, recognises
  // {success:false} bodies and inactive calendars, and queues failures for retry.
  const pushBookingToGHL = useCallback(async (row: any, actionType: 'create' | 'update') => {
    const logAction = actionType === 'create' ? 'push_booking' : 'update_booking';
    const result = await pushToGHL('push-booking', { booking: row }, {
      entityType: 'booking', entityId: row.id, actionType,
    });
    if (result.outcome === 'success' || result.outcome === 'inactive') {
      const skipped = result.data?.skipped;
      await logSync(logAction, row.id, { room: row.room_name, ghl_status: skipped ? `skipped:${skipped}` : 'success' }, 'success');
    } else {
      console.warn(`[CliqCRM Sync] push-booking (${actionType}) failed, queued:`, result.error);
      await logSync(logAction, row.id, { room: row.room_name, error: result.error }, 'error');
    }
  }, [logSync]);

  // Let the CRM automations (task templates, option expiry, …) act on this
  // booking right away instead of waiting for the next scheduled run.
  const runAutomationsFor = useCallback((bookingId: string, row?: { inquiry_id?: string | null; contact_id?: string | null }) => {
    supabase.functions.invoke('crm-automations', { body: { source: 'app', booking_id: bookingId } }).catch(() => { /* cron catches up */ });
    // Date/time/guest count of a reservation feed the offerte fields on the GHL contact
    if (row?.inquiry_id) {
      supabase.functions.invoke('stage-offerte', { body: { inquiry_id: row.inquiry_id, bump: false } }).catch(() => { /* best effort */ });
      supabase.functions.invoke('stage-reservering', { body: { inquiry_id: row.inquiry_id, refresh: true } }).catch(() => { /* best effort */ });
    } else if (row?.contact_id) {
      supabase.functions.invoke('stage-offerte', { body: { contact_id: row.contact_id, bump: false } }).catch(() => { /* best effort */ });
    }
  }, []);

  // A typo in the year (e.g. 0026-06-23) is accepted by the date input but makes
  // GHL reject the appointment on every sync run. Refuse impossible dates up front.
  const rejectInvalidDate = useCallback((date: string | undefined): boolean => {
    const year = Number(String(date || '').slice(0, 4));
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) && year >= 2000 && year <= 2100) return false;
    toast({ title: 'Ongeldige datum', description: `Controleer het jaartal (${date || 'leeg'}).`, variant: 'destructive' });
    return true;
  }, [toast]);

  const addBooking = useCallback(async (booking: Omit<Booking, 'id'>): Promise<{ success: boolean; conflicts?: Booking[] }> => {
    if (!user) return { success: false };
    if (rejectInvalidDate(booking.date)) return { success: false };
    const startMin = booking.startHour * 60 + (booking.startMinute ?? 0);
    const endMin = booking.endHour * 60 + (booking.endMinute ?? 0);

    // Local conflict check (includes combined room logic)
    const localConflicts = checkConflicts(booking.date, booking.roomName, startMin, endMin, undefined, booking.status);
    if (localConflicts.length > 0) {
      const conflictRooms = [...new Set(localConflicts.map(c => c.roomName))].join(', ');
      toast({ title: 'Dubbele boeking niet toegestaan', description: `Conflict met: ${conflictRooms}`, variant: 'destructive' });
      await logSync('conflict_detected', null, { room: booking.roomName, conflicts: localConflicts.map(c => ({ id: c.id, room: c.roomName })) }, 'conflict');
      return { success: false, conflicts: localConflicts };
    }

    // Server-side conflict check (includes combined room logic)
    const serverConflicts = await serverConflictCheck(booking.date, booking.roomName, startMin, endMin, undefined, booking.status);
    if (serverConflicts.length > 0) {
      const conflictRooms = [...new Set(serverConflicts.map(c => c.roomName))].join(', ');
      toast({ title: 'Dubbele boeking niet toegestaan', description: `Server conflict met: ${conflictRooms}`, variant: 'destructive' });
      await fetchBookings();
      await logSync('conflict_detected', null, { room: booking.roomName, conflicts: serverConflicts.map(c => ({ id: c.id, room: c.roomName })) }, 'conflict');
      return { success: false, conflicts: serverConflicts };
    }

    const { data, error } = await supabase.from('bookings').insert({
      user_id: user.id,
      room_name: booking.roomName,
      date: booking.date,
      start_hour: booking.startHour,
      start_minute: booking.startMinute ?? 0,
      end_hour: booking.endHour,
      end_minute: booking.endMinute ?? 0,
      title: booking.title,
      contact_name: booking.contactName,
      contact_id: booking.contactId || null,
      company_id: booking.companyId || null,
      inquiry_id: booking.inquiryId || null,
      status: booking.status,
      option_expires_at: booking.status === 'option' ? (booking.optionExpiresAt || null) : null,
      notes: booking.notes || null,
      guest_count: booking.guestCount ?? 0,
      room_setup: booking.roomSetup || null,
      requirements: booking.requirements || null,
      preparation_status: booking.preparationStatus || 'pending',
    } as any).select().single();
    if (error) {
      toast({ title: 'Fout bij aanmaken boeking', description: error.message, variant: 'destructive' });
      return { success: false };
    }
    if (data) {
      // Optimistic: add to local state immediately
      const newBooking: Booking = {
        id: data.id,
        reservationNumber: (data as any).reservation_number ? (data as any).reservation_number.replace(/^RES-/, '#') : undefined,
        roomName: data.room_name as RoomName,
        date: data.date,
        startHour: data.start_hour,
        startMinute: data.start_minute ?? 0,
        endHour: data.end_hour,
        endMinute: data.end_minute ?? 0,
        title: data.title,
        contactName: data.contact_name,
        contactId: data.contact_id || undefined,
        companyId: (data as any).company_id || undefined,
        inquiryId: (data as any).inquiry_id || undefined,
        status: data.status as Booking['status'],
        notes: data.notes || undefined,
        guestCount: (data as any).guest_count ?? 0,
        roomSetup: (data as any).room_setup || undefined,
        requirements: (data as any).requirements || undefined,
        preparationStatus: (data as any).preparation_status || 'pending',
        assignedTo: (data as any).assigned_to || undefined,
        ghlEventId: (data as any).ghl_event_id || undefined,
      };
      setBookings(prev => [...prev, newBooking]);

      // GHL push in background (fire-and-forget)
      void pushBookingToGHL(data, 'create').then(() => runAutomationsFor(data.id, data));
    }
    return { success: true };
  }, [user, fetchBookings, toast, checkConflicts, serverConflictCheck, pushBookingToGHL, runAutomationsFor]);

  const addBookings = useCallback(async (newBookings: Omit<Booking, 'id'>[]): Promise<{ success: boolean; conflicts?: Booking[] }> => {
    if (!user || newBookings.length === 0) return { success: false };
    if (newBookings.some((b) => rejectInvalidDate(b.date))) return { success: false };
    // Check conflicts for each booking (with combined room logic)
    for (const b of newBookings) {
      const startMin = b.startHour * 60 + (b.startMinute ?? 0);
      const endMin = b.endHour * 60 + (b.endMinute ?? 0);
      const serverConflicts = await serverConflictCheck(b.date, b.roomName, startMin, endMin, undefined, b.status);
      if (serverConflicts.length > 0) {
        const conflictRooms = [...new Set(serverConflicts.map(c => c.roomName))].join(', ');
        toast({ title: 'Dubbele boeking niet toegestaan', description: `Conflict met ${conflictRooms} op ${b.date}.`, variant: 'destructive' });
        await fetchBookings();
        return { success: false, conflicts: serverConflicts };
      }
    }

    const rows = newBookings.map((b) => ({
      user_id: user.id,
      room_name: b.roomName,
      date: b.date,
      start_hour: b.startHour,
      start_minute: b.startMinute ?? 0,
      end_hour: b.endHour,
      end_minute: b.endMinute ?? 0,
      title: b.title,
      contact_name: b.contactName,
      contact_id: b.contactId || null,
      company_id: b.companyId || null,
      inquiry_id: b.inquiryId || null,
      status: b.status,
      option_expires_at: b.status === 'option' ? (b.optionExpiresAt || null) : null,
      notes: b.notes || null,
      guest_count: b.guestCount ?? 0,
      room_setup: b.roomSetup || null,
      requirements: b.requirements || null,
      preparation_status: b.preparationStatus || 'pending',
    } as any));
    const { data, error } = await supabase.from('bookings').insert(rows).select();
    if (error) {
      toast({ title: 'Fout bij aanmaken boekingen', description: error.message, variant: 'destructive' });
      return { success: false };
    }
    // GHL push in background, one at a time to respect GHL rate limits
    void (async () => {
      for (const booking of data || []) {
        await pushBookingToGHL(booking, 'create');
        runAutomationsFor(booking.id, booking);
      }
    })();
    await fetchBookings();
    return { success: true };
  }, [user, fetchBookings, toast, serverConflictCheck, pushBookingToGHL, runAutomationsFor]);

  const updateBooking = useCallback(async (updated: Booking): Promise<{ success: boolean; conflicts?: Booking[] }> => {
    if (rejectInvalidDate(updated.date)) return { success: false };
    const existingBooking = bookings.find((booking) => booking.id === updated.id);
    const resolvedGuestCount = updated.guestCount ?? existingBooking?.guestCount ?? 0;
    const startMin = updated.startHour * 60 + (updated.startMinute ?? 0);
    const endMin = updated.endHour * 60 + (updated.endMinute ?? 0);

    // Server-side conflict check with combined room logic
    const serverConflicts = await serverConflictCheck(updated.date, updated.roomName, startMin, endMin, updated.id, updated.status);
    if (serverConflicts.length > 0) {
      const conflictRooms = [...new Set(serverConflicts.map(c => c.roomName))].join(', ');
      toast({ title: 'Dubbele boeking niet toegestaan', description: `Conflict met: ${conflictRooms}`, variant: 'destructive' });
      await fetchBookings();
      return { success: false, conflicts: serverConflicts };
    }

    const { data, error } = await supabase.from('bookings').update({
      room_name: updated.roomName,
      date: updated.date,
      start_hour: updated.startHour,
      start_minute: updated.startMinute ?? 0,
      end_hour: updated.endHour,
      end_minute: updated.endMinute ?? 0,
      title: updated.title,
      contact_name: updated.contactName,
      contact_id: updated.contactId || null,
      company_id: updated.companyId || null,
      inquiry_id: updated.inquiryId ?? null,
      status: updated.status,
      option_expires_at: updated.status === 'option' ? (updated.optionExpiresAt || null) : null,
      notes: updated.notes || null,
      guest_count: resolvedGuestCount,
      room_setup: updated.roomSetup || null,
      requirements: updated.requirements || null,
      preparation_status: updated.preparationStatus || 'pending',
      assigned_to: updated.assignedTo || null,
      status_reason: updated.statusReason || null,
    } as any).eq('id', updated.id).select().single();
    if (error) {
      toast({ title: 'Fout bij bijwerken boeking', description: error.message, variant: 'destructive' });
      return { success: false };
    }
    if (data) {
      // GHL push in background (fire-and-forget)
      void pushBookingToGHL(data, 'update').then(() => runAutomationsFor(data.id, data));
      await fetchBookings();
    }
    return { success: true };
  }, [bookings, fetchBookings, toast, serverConflictCheck, pushBookingToGHL, runAutomationsFor]);

  const deleteBooking = useCallback(async (id: string) => {
    // Optimistic removal — instantly remove from UI state to prevent "spring back"
    const previousBookings = bookings;
    setBookings((prev) => prev.filter((b) => b.id !== id));

    const { data: existing } = await supabase.from('bookings').select('ghl_event_id').eq('id', id).single();
    const ghlEventId = (existing as any)?.ghl_event_id;
    
    // Delete from GHL FIRST (failures are queued for retry by pushToGHL)
    if (ghlEventId) {
      const result = await pushToGHL('delete-booking', { ghl_event_id: ghlEventId }, {
        entityType: 'booking', entityId: id, actionType: 'delete',
      });
      if (result.outcome === 'success' || result.outcome === 'inactive') {
        await logSync('delete_booking', id, { ghl_event_id: ghlEventId, ghl_status: 'success' }, 'success');
      } else {
        console.warn('[CliqCRM Sync] delete-booking failed, queued:', result.error);
        await logSync('delete_booking', id, { ghl_event_id: ghlEventId, error: result.error }, 'error');
      }
    }
    
    const { error } = await supabase.from('bookings').delete().eq('id', id);
    if (error) {
      // Rollback optimistic removal
      setBookings(previousBookings);
      toast({ title: 'Fout bij verwijderen boeking', description: error.message, variant: 'destructive' });
      return;
    }
    // Don't fetchBookings here — optimistic state is already correct
    // Realtime subscription will confirm the deletion
  }, [bookings, toast, logSync]);

  return (
    <BookingsContext.Provider value={{ bookings, loading, addBooking, addBookings, updateBooking, deleteBooking, refetch: fetchBookings, checkConflicts }}>
      {children}
    </BookingsContext.Provider>
  );
}

export function useBookings() {
  const ctx = useContext(BookingsContext);
  if (!ctx) throw new Error('useBookings must be used within BookingsProvider');
  return ctx;
}
