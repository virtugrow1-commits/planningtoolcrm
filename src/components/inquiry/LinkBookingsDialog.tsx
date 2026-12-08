import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { formatDate } from '@/lib/formatters';

interface Row {
  id: string;
  date: string;
  start_hour: number;
  start_minute: number | null;
  end_hour: number;
  end_minute: number | null;
  room_name: string | null;
  title: string | null;
  status: string;
  inquiry_id: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inquiryId: string;
  contactId?: string | null;
  companyId?: string | null;
  onSaved?: () => void;
}

const COLS = 'id, date, start_hour, start_minute, end_hour, end_minute, room_name, title, status, inquiry_id';
const pad = (n: number | null) => String(n ?? 0).padStart(2, '0');
const tijd = (r: Row) => `${pad(r.start_hour)}:${pad(r.start_minute)} – ${pad(r.end_hour)}:${pad(r.end_minute)}`;

/** Bestaande reserveringen van dezelfde contactpersoon/bedrijf aan deze aanvraag koppelen of loskoppelen. */
export default function LinkBookingsDialog({ open, onOpenChange, inquiryId, contactId, companyId, onSaved }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showPast, setShowPast] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const queryKey = ['link-bookings', inquiryId, contactId ?? null, companyId ?? null];

  const { data: rows = [], isLoading } = useQuery({
    queryKey,
    enabled: open,
    queryFn: async (): Promise<Row[]> => {
      const byId = new Map<string, Row>();
      const add = (data: any[] | null) => (data ?? []).forEach((r) => byId.set(r.id, r as Row));
      const linked = await supabase.from('bookings').select(COLS).eq('inquiry_id', inquiryId);
      if (linked.error) throw linked.error;
      add(linked.data);
      const loose = () => supabase.from('bookings').select(COLS).is('inquiry_id', null).in('status', ['confirmed', 'option']).limit(1000);
      if (contactId) {
        const r = await loose().eq('contact_id', contactId);
        if (r.error) throw r.error;
        add(r.data);
      }
      if (companyId) {
        const r = await loose().eq('company_id', companyId);
        if (r.error) throw r.error;
        add(r.data);
      }
      return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || a.start_hour - b.start_hour);
    },
  });

  useEffect(() => {
    if (open) setSelected(new Set(rows.filter((r) => r.inquiry_id === inquiryId).map((r) => r.id)));
  }, [open, rows, inquiryId]);

  const today = new Date().toISOString().slice(0, 10);
  const visible = useMemo(
    () => rows.filter((r) => showPast || r.date >= today || r.inquiry_id === inquiryId),
    [rows, showPast, today, inquiryId],
  );
  const hiddenPast = rows.length - visible.length;

  const toggle = (id: string, on: boolean) => setSelected((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const allVisibleSelected = visible.length > 0 && visible.every((r) => selected.has(r.id));
  const toggleAll = (on: boolean) => setSelected((prev) => {
    const next = new Set(prev);
    visible.forEach((r) => { if (on) next.add(r.id); else next.delete(r.id); });
    return next;
  });

  const handleSave = async () => {
    const toLink = rows.filter((r) => selected.has(r.id) && r.inquiry_id !== inquiryId).map((r) => r.id);
    const toUnlink = rows.filter((r) => !selected.has(r.id) && r.inquiry_id === inquiryId).map((r) => r.id);
    if (!toLink.length && !toUnlink.length) { onOpenChange(false); return; }
    setSaving(true);
    try {
      if (toLink.length) {
        // Alleen nog losse reserveringen: nooit een koppeling met een andere aanvraag overschrijven
        const { error } = await supabase.from('bookings').update({ inquiry_id: inquiryId }).in('id', toLink).is('inquiry_id', null);
        if (error) throw error;
      }
      if (toUnlink.length) {
        const { error } = await supabase.from('bookings').update({ inquiry_id: null }).in('id', toUnlink).eq('inquiry_id', inquiryId);
        if (error) throw error;
      }
      await queryClient.invalidateQueries({ queryKey });
      const delen = [toLink.length ? `${toLink.length} gekoppeld` : '', toUnlink.length ? `${toUnlink.length} losgekoppeld` : ''].filter(Boolean);
      toast({ title: 'Reserveringen bijgewerkt', description: delen.join(', ') });
      onSaved?.();
      onOpenChange(false);
    } catch (e: any) {
      toast({ title: 'Koppelen mislukt', description: e?.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Bestaande reserveringen koppelen</DialogTitle>
          <DialogDescription>
            Vink aan welke reserveringen bij deze aanvraag horen. Je ziet de reserveringen van dezelfde contactpersoon en hetzelfde bedrijf die nog bij geen aanvraag horen.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={allVisibleSelected} onCheckedChange={(v) => toggleAll(v === true)} disabled={!visible.length} />
            Alles selecteren
          </label>
          <div className="flex items-center gap-2">
            <Switch id="link-bookings-past" checked={showPast} onCheckedChange={setShowPast} />
            <Label htmlFor="link-bookings-past" className="text-sm font-normal">Ook eerdere tonen</Label>
          </div>
        </div>

        <div className="max-h-[50vh] overflow-y-auto rounded-md border border-border divide-y divide-border">
          {isLoading ? (
            <p className="p-4 text-sm text-muted-foreground">Laden…</p>
          ) : visible.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              Geen losse reserveringen gevonden{hiddenPast ? ` (${hiddenPast} eerdere verborgen)` : ''}.
            </p>
          ) : visible.map((r) => (
            <label key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
              <Checkbox checked={selected.has(r.id)} onCheckedChange={(v) => toggle(r.id, v === true)} />
              <span className="w-24 shrink-0 font-medium tabular-nums">{formatDate(r.date)}</span>
              <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{tijd(r)}</span>
              <span className="min-w-0 flex-1 truncate">{r.room_name || '—'}{r.title ? ` · ${r.title}` : ''}</span>
              {r.status === 'option' && <Badge variant="secondary" className="shrink-0">Optie</Badge>}
              {r.inquiry_id === inquiryId && <Badge variant="outline" className="shrink-0">Gekoppeld</Badge>}
            </label>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuleren</Button>
          <Button onClick={handleSave} disabled={saving || isLoading}>
            {saving ? 'Opslaan…' : `Opslaan (${selected.size} gekoppeld)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
