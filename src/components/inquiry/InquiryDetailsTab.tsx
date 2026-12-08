import { formatContactName } from '@/lib/names';
import { formatDate, formatDateTime } from '@/lib/formatters';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { format } from 'date-fns';
import { nl } from 'date-fns/locale';
import { useNavigate } from 'react-router-dom';
import { Inquiry, ROOMS } from '@/types/crm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CalendarIcon, Users, Euro, User, Building2, FileText, MapPin, Trash2, RefreshCw, ArrowRight, UserCheck, Clock, MessageCircle, CalendarPlus, BadgeCheck, Receipt, Link2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { useCallback, useEffect, useState } from 'react';
import type { Document } from '@/hooks/useDocuments';
import { isSentStatus, isSignedStatus } from '@/lib/documentKind';
import { useLanguage } from '@/contexts/LanguageContext';
import { InfoRow } from '@/components/detail/DetailPageComponents';
import TeamMemberSelect from '@/components/TeamMemberSelect';
import CrmCombobox from '@/components/CrmCombobox';
import { useCompaniesContext } from '@/contexts/CompaniesContext';
import { parseInquiryMessage } from '@/lib/inquiryMessage';
import OfferteOntvangerPicker from '@/components/inquiry/OfferteOntvangerPicker';
import LinkBookingsDialog from '@/components/inquiry/LinkBookingsDialog';
import { describeInvokeError } from '@/lib/ghlSync';
import AanvangTijden, { saveAanvangTijden, type Tijden } from '@/components/inquiry/AanvangTijden';

/** Adres van de offertetool (eigen app); te overschrijven met VITE_OFFERTETOOL_URL. */
const OFFERTETOOL_URL = String(import.meta.env.VITE_OFFERTETOOL_URL || 'https://offertemodulle.cliqmakers.nl').replace(/\/$/, '');

const PIPELINE_COLUMNS: { key: Inquiry['status']; label: string; badgeClass: string }[] = [
  { key: 'new', label: 'Nieuwe Aanvraag', badgeClass: 'status-new' },
  { key: 'contacted', label: 'Lopend Contact', badgeClass: 'status-contacted' },
  { key: 'option', label: 'Optie', badgeClass: 'status-option' },
  { key: 'quoted', label: 'Offerte Verzonden', badgeClass: 'status-quoted' },
  { key: 'quote_revised', label: 'Aangepaste Offerte', badgeClass: 'status-quoted' },
  { key: 'reserved', label: 'Reservering', badgeClass: 'status-converted' },
  { key: 'script', label: 'Draaiboek Maken', badgeClass: 'status-option' },
  { key: 'confirmed', label: 'Definitieve Reservering', badgeClass: 'status-converted' },
  { key: 'invoiced', label: 'Facturatie', badgeClass: 'status-new' },
  { key: 'lost', label: 'Vervallen / Verloren', badgeClass: 'status-lost' },
  { key: 'converted', label: 'Afgehandeld', badgeClass: 'status-converted' },
  { key: 'after_sales', label: 'After Sales', badgeClass: 'status-converted' },
  { key: 'condolence_reminder', label: 'Condoleance Herdenkingen', badgeClass: 'status-contacted' },
];

export { PIPELINE_COLUMNS };

interface Props {
  inquiry: Inquiry;
  editing: boolean;
  form: Inquiry | null;
  setForm: (f: Inquiry | null) => void;
  contact: any;
  company: any;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onStartEdit: () => void;
  onConvert: () => void;
  onCreateOption: () => void;
  onStatusChange: () => void;
  refetch: () => Promise<void>;
  existingOption?: { id: string; date: string } | null;
  /** Documenten van deze aanvraag (of het contact) */
  documents?: Document[];
}

/* InfoRow is now imported from @/components/detail/DetailPageComponents */

export default function InquiryDetailsTab({ inquiry, editing, form, setForm, contact, company, onSave, onCancel, onDelete, onStartEdit, onConvert, onCreateOption, onStatusChange, refetch, existingOption, documents = [] }: Props) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const { companies } = useCompaniesContext();
  const [enriching, setEnriching] = useState(false);
  const [staging, setStaging] = useState(false);
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [ontvangerId, setOntvangerId] = useState(inquiry.contactId || '');
  const [opNaamVan, setOpNaamVan] = useState('');
  // "Op naam van" los ophalen: werkt ook als de kolom nog niet bestaat (dan leeg)
  const [opNaamVanOpgeslagen, setOpNaamVanOpgeslagen] = useState('');
  const loadOpNaamVan = useCallback(async () => {
    const { data, error } = await supabase.from('inquiries').select('op_naam_van' as any).eq('id', inquiry.id).maybeSingle();
    setOpNaamVanOpgeslagen(!error && data ? ((data as any).op_naam_van ?? '') : '');
  }, [inquiry.id]);
  useEffect(() => { loadOpNaamVan(); }, [loadOpNaamVan]);
  // Kostenplaats los ophalen (zoals "Op naam van")
  const [kostenplaatsOpgeslagen, setKostenplaatsOpgeslagen] = useState('');
  const [kostenplaats, setKostenplaats] = useState('');
  const loadKostenplaats = useCallback(async () => {
    const { data, error } = await supabase.from('inquiries').select('kostenplaats' as any).eq('id', inquiry.id).maybeSingle();
    setKostenplaatsOpgeslagen(!error && data ? ((data as any).kostenplaats ?? '') : '');
  }, [inquiry.id]);
  useEffect(() => { loadKostenplaats(); }, [loadKostenplaats]);
  useEffect(() => { if (editing) setKostenplaats(kostenplaatsOpgeslagen); }, [editing, kostenplaatsOpgeslagen]);
  const handleSave = async () => {
    const nieuw = kostenplaats.trim();
    if (nieuw !== kostenplaatsOpgeslagen.trim()) {
      const { error } = await supabase.from('inquiries').update({ kostenplaats: nieuw || null } as any).eq('id', inquiry.id);
      if (error) {
        toast({ title: 'Kostenplaats niet opgeslagen', description: error.message, variant: 'destructive' });
        return;
      }
      setKostenplaatsOpgeslagen(nieuw);
    }
    onSave();
  };
  // Start-/eindtijd voor de documenten (alleen bewerkbaar zonder optie/reservering)
  const huidigeTijden: Tijden = {
    start: (inquiry.preferredStartTime || '').slice(0, 5),
    eind: (inquiry.preferredEndTime || '').slice(0, 5),
  };
  const [tijden, setTijden] = useState<Tijden>(huidigeTijden);
  const [tijdUitBoeking, setTijdUitBoeking] = useState(false);
  const resetTijden = () => setTijden({
    start: (inquiry.preferredStartTime || '').slice(0, 5),
    eind: (inquiry.preferredEndTime || '').slice(0, 5),
  });
  const bewaarTijden = async () => {
    if (!tijdUitBoeking) await saveAanvangTijden(inquiry.id, tijden, huidigeTijden);
  };

  const openStageDialog = (o: boolean) => {
    if (staging) return;
    if (o) {
      resetTijden();
      // Bij openen altijd starten vanaf wat er nu op de aanvraag staat
      setOntvangerId(inquiry.contactId || '');
      setOpNaamVan(opNaamVanOpgeslagen);
    }
    setStageDialogOpen(o);
  };
  const revisie = inquiry.offerteRevisie ?? 0;
  const nextRevisie = String(revisie + 1).padStart(2, '0');

  const handleStageOfferte = async () => {
    // Tabblad direct bij de klik openen (anders blokkeert de browser het na het wachten).
    const offerteUrl = `${OFFERTETOOL_URL}/offertes/nieuw?buut=${inquiry.id}`;
    const tab = window.open('', '_blank');
    if (tab) tab.document.title = 'Offerte wordt klaargezet…';
    setStaging(true);
    try {
      await bewaarTijden();
      const { data, error } = await supabase.functions.invoke('stage-offerte', {
        body: {
          inquiry_id: inquiry.id,
          ontvanger_contact_id: ontvangerId || undefined,
          op_naam_van: opNaamVan,
        },
      });
      if (error) throw error;
      if (data?.ok === false) throw new Error(data?.error || 'Onbekende fout');
      const ontvanger = data?.ontvanger;
      // De offertetool maakt de offerte meteen aan met alle gegevens van deze aanvraag
      // (of opent het concept dat er al is) en kiest het passende sjabloon.
      if (tab) tab.location.href = offerteUrl;
      toast({
        title: 'Offerte staat klaar in de offertetool',
        description: ontvanger?.naam
          ? `Voor ${ontvanger.naam}${ontvanger.email ? ` (${ontvanger.email})` : ''}. Controleer de offerte en verstuur hem vanuit de offertetool.`
          : 'Controleer de offerte en verstuur hem vanuit de offertetool.',
        action: tab ? undefined : <ToastAction altText="Offerte openen" onClick={() => window.open(offerteUrl, '_blank')}>Openen</ToastAction>,
      });
      await loadOpNaamVan();
      await refetch();
    } catch (e: any) {
      tab?.close();
      toast({ title: 'Offerte klaarzetten mislukt', description: await describeInvokeError(e), variant: 'destructive' });
    } finally {
      setStaging(false);
      setStageDialogOpen(false);
    }
  };
  // ---- Reserveringsbevestiging -------------------------------------------
  const ACCEPTED_STATUSES: Inquiry['status'][] = ['reserved', 'script', 'confirmed', 'invoiced', 'after_sales', 'converted'];
  // Alleen documenten van déze aanvraag, of van hetzelfde contact zonder aanvraag-koppeling
  // die na het aanmaken van de aanvraag zijn verstuurd/getekend (zelfde regel als stage-reservering).
  const since = inquiry.createdAt || '';
  // Een document van vóór de aanvraag telt nooit mee (ook niet als het gekoppeld is):
  // tonen mag, overnemen voor een nieuwe offerte niet.
  const notBefore = (date: string | null) => !since || !date || Date.parse(String(date)) >= Date.parse(since);
  const belongsHere = (d: Document, date: string | null) =>
    (d.inquiryId === inquiry.id && notBefore(date)) || (!d.inquiryId && (!since || (!!date && notBefore(date))));
  const signedQuote = documents
    .filter(d => d.kind === 'offerte' && isSignedStatus(d.status) && belongsHere(d, d.signedAt))
    .sort((a, b) => (Number(b.inquiryId === inquiry.id) - Number(a.inquiryId === inquiry.id)) || String(b.signedAt).localeCompare(String(a.signedAt)))[0];
  const confirmationDocs = documents.filter(d => d.kind === 'reserveringsbevestiging' && isSentStatus(d.status) && belongsHere(d, d.sentAt));
  const quoteAccepted = Boolean(signedQuote) || ACCEPTED_STATUSES.includes(inquiry.status);
  const [resInfo, setResInfo] = useState<{ nummer: string | null; op: string | null }>({ nummer: null, op: null });
  const [stagingRes, setStagingRes] = useState(false);
  const [resDialogOpen, setResDialogOpen] = useState(false);
  const [linkBookingsOpen, setLinkBookingsOpen] = useState(false);

  // Los opgehaald: werkt ook als de nieuwe kolommen nog niet bestaan (dan blijft het leeg)
  const loadResInfo = useCallback(async () => {
    const { data, error } = await supabase.from('inquiries').select('reservation_number, reservering_gestaged_op' as any).eq('id', inquiry.id).maybeSingle();
    if (!error && data) setResInfo({ nummer: (data as any).reservation_number ?? null, op: (data as any).reservering_gestaged_op ?? null });
  }, [inquiry.id]);
  useEffect(() => { loadResInfo(); }, [loadResInfo]);

  const handleStageReservering = async () => {
    setStagingRes(true);
    try {
      await bewaarTijden();
      const { data, error } = await supabase.functions.invoke('stage-reservering', {
        body: { inquiry_id: inquiry.id, force: !quoteAccepted },
      });
      if (error) throw error;
      if (data?.ok === false) throw new Error(data?.error || 'Onbekende fout');
      const begrotingOk = data?.begroting_bron === 'factuur';
      const vervangen: string[] = Array.isArray(data?.vervangen_aanvragen) ? data.vervangen_aanvragen : [];
      if (vervangen.length) {
        toast({
          title: `Velden bevatten nu ${data?.reserveringsnummer ?? 'deze aanvraag'}`,
          description: `Dit contact heeft ook ${vervangen.join(', ')}. CliqCRM bewaart maar één set gegevens per contact: maak de reserveringsbevestiging nu aan, voordat een andere aanvraag wordt klaargezet.`,
        });
      }
      toast({
        title: `Reserveringsbevestiging klaargezet (${data?.reserveringsnummer ?? ''})`,
        description: begrotingOk
          ? 'Inclusief de begroting van de getekende offerte. Maak in CliqCRM het document aan vanuit het sjabloon Reserveringsbevestiging.'
          : `Let op: begroting niet compleet${data?.begroting_melding ? ` (${data.begroting_melding})` : ''}. ${data?.begroting_bron === 'document_totaal' ? 'Alleen het totaalbedrag is ingevuld.' : ''}`,
        variant: begrotingOk ? undefined : 'destructive',
      });
      await loadResInfo();
      await refetch();
    } catch (e: any) {
      const melding = await describeInvokeError(e);
      toast({
        title: 'Reserveringsbevestiging klaarzetten mislukt',
        description: melding,
        variant: 'destructive',
        action: /geen datum/i.test(melding)
          ? <ToastAction altText="Bestaande reserveringen koppelen" onClick={() => setLinkBookingsOpen(true)}>Reserveringen koppelen</ToastAction>
          : undefined,
      });
    } finally {
      setStagingRes(false);
      setResDialogOpen(false);
    }
  };

  const col = PIPELINE_COLUMNS.find(c => c.key === inquiry.status);

  // Parse message field for structured display (velden + vrije tekst, originele volgorde)
  const { fields: structuredFields, freeText } = parseInquiryMessage(inquiry.message);

  const current = editing ? form! : inquiry;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Left: Core details */}
      <div className="space-y-5">
        <div className="rounded-xl bg-card p-5 card-shadow space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-foreground">{t('detail.inquiryDetails')}</h3>
            <Badge variant="secondary" className={cn('text-[11px] font-medium', col?.badgeClass)}>{t(`status.${inquiry.status}`)}</Badge>
          </div>

          {editing ? (
            <div className="space-y-3">
              <div><Label>{t('inquiries.contactPerson')}</Label><Input value={form!.contactName} onChange={(e) => setForm({ ...form!, contactName: e.target.value })} /></div>
              <div>
                <Label>{t('crm.company')}</Label>
                <CrmCombobox
                  options={companies.map(co => ({
                    id: co.id,
                    label: co.name,
                    secondary: co.city || co.email || undefined,
                    searchText: `${co.name} ${co.city || ''} ${co.kvk || ''} ${co.email || ''}`,
                  }))}
                  value={form!.companyId || ''}
                  onSelect={(id) => setForm({ ...form!, companyId: id || undefined })}
                  placeholder="Selecteer bedrijf..."
                  searchPlaceholder="Zoek bedrijf..."
                  popoverWidth="w-[340px]"
                />
              </div>
              <div><Label>Kostenplaats</Label><Input value={kostenplaats} maxLength={100} placeholder="Bijv. KP-2026/014 (leeg = n.v.t.)" onChange={(e) => setKostenplaats(e.target.value)} /></div>
              <div><Label>Titel</Label><Input value={form!.title || ''} onChange={(e) => setForm({ ...form!, title: e.target.value || undefined })} /></div>
              <div><Label>{t('inquiries.eventType')}</Label><Input value={form!.eventType} onChange={(e) => setForm({ ...form!, eventType: e.target.value })} /></div>
              <div><Label>{t('inquiries.preferredDate')}</Label><Input type="date" value={form!.preferredDate} onChange={(e) => setForm({ ...form!, preferredDate: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label>{language === 'en' ? 'Preferred time from' : 'Voorkeurstijd van'}</Label><Input type="time" value={form!.preferredStartTime || ''} onChange={(e) => setForm({ ...form!, preferredStartTime: e.target.value })} /></div>
                <div><Label>{language === 'en' ? 'Preferred time to' : 'Voorkeurstijd tot'}</Label><Input type="time" value={form!.preferredEndTime || ''} onChange={(e) => setForm({ ...form!, preferredEndTime: e.target.value })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label>{t('inquiries.guestCount')}</Label><Input type="number" min={0} value={form!.guestCount || ''} onChange={(e) => setForm({ ...form!, guestCount: Number(e.target.value) })} /></div>
                <div><Label>{t('inquiries.budget')} (€)</Label><Input type="number" min={0} value={form!.budget || ''} onChange={(e) => setForm({ ...form!, budget: Number(e.target.value) || undefined })} /></div>
              </div>
              <div>
                <Label>{t('inquiries.roomPreference')}</Label>
                <Select value={form!.roomPreference || ''} onValueChange={(v) => setForm({ ...form!, roomPreference: v })}>
                  <SelectTrigger><SelectValue placeholder={t('common.optional')} /></SelectTrigger>
                  <SelectContent>
                    {ROOMS.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                    <SelectItem value="Condoleance & Herdenkingen">Condoleance & Herdenkingen</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t('common.status')}</Label>
                <Select value={form!.status} onValueChange={(v: Inquiry['status']) => setForm({ ...form!, status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{PIPELINE_COLUMNS.map(c => <SelectItem key={c.key} value={c.key}>{t(`status.${c.key}`)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t('common.source')}</Label>
                <Select value={form!.source} onValueChange={(v) => setForm({ ...form!, source: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Handmatig">{t('source.manual')}</SelectItem>
                    <SelectItem value="Website">{t('source.website')}</SelectItem>
                    <SelectItem value="Telefoon">{t('source.phone')}</SelectItem>
                    <SelectItem value="Email">{t('source.email')}</SelectItem>
                    <SelectItem value="GHL">{t('source.ghl')}</SelectItem>
                  </SelectContent>
              </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Datum laatste contact</Label><Input type="date" value={form!.lastContactAt || ''} onChange={(e) => setForm({ ...form!, lastContactAt: e.target.value || undefined })} /></div>
                <div><Label>Datum volgende actie</Label><Input type="date" value={form!.nextActionAt || ''} onChange={(e) => setForm({ ...form!, nextActionAt: e.target.value || undefined })} /></div>
              </div>
              <div><Label>{t('tasks.assignedTo')}</Label><TeamMemberSelect value={form!.assignedTo} onValueChange={(v) => setForm({ ...form!, assignedTo: v })} /></div>
              <div><Label>{t('common.notes')}</Label><Textarea value={form!.message} onChange={(e) => setForm({ ...form!, message: e.target.value })} rows={4} /></div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1" onClick={onCancel}>{t('common.cancel')}</Button>
                <Button size="sm" className="flex-1" onClick={handleSave}>{t('common.save')}</Button>
              </div>
              <Button variant="destructive" size="sm" className="w-full" onClick={onDelete}><Trash2 size={14} className="mr-1" /> {t('inquiries.deleteInquiry')}</Button>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <InfoRow icon={<User size={14} />} label={t('inquiries.contactPerson')} value={inquiry.contactName} onClick={contact ? () => navigate(`/crm/${contact.id}`) : undefined} />
              {opNaamVanOpgeslagen && <InfoRow icon={<BadgeCheck size={14} />} label={language === 'en' ? 'On behalf of' : 'Op naam van'} value={opNaamVanOpgeslagen} />}
              {company && <InfoRow icon={<Building2 size={14} />} label={t('crm.company')} value={company.name} onClick={() => navigate(`/companies/${company.id}`)} />}
              <InfoRow icon={<Receipt size={14} />} label="Kostenplaats" value={kostenplaatsOpgeslagen || 'n.v.t.'} />
              <InfoRow icon={<CalendarIcon size={14} />} label={t('inquiries.preferredDate')} value={formatDate(inquiry.preferredDate)} />
              {(inquiry.preferredStartTime || inquiry.preferredEndTime) && (
                <InfoRow icon={<Clock size={14} />} label={t('inquiries.preferredTime')} value={`${inquiry.preferredStartTime || '—'} – ${inquiry.preferredEndTime || '—'}`} />
              )}
              <InfoRow icon={<Users size={14} />} label={t('inquiries.guestCount')} value={`${inquiry.guestCount}`} />
              {inquiry.lastContactAt && <InfoRow icon={<Users size={14} />} label="Laatste contact" value={inquiry.lastContactAt.split('-').reverse().join('-')} />}
              {inquiry.nextActionAt && <InfoRow icon={<Users size={14} />} label="Volgende actie" value={inquiry.nextActionAt.split('-').reverse().join('-')} />}
              <InfoRow icon={<Euro size={14} />} label={t('inquiries.budget')} value={inquiry.budget ? `€${inquiry.budget.toLocaleString('nl-NL', { minimumFractionDigits: 2 })}` : '—'} />
              <InfoRow icon={<MapPin size={14} />} label={t('inquiries.roomPreference')} value={inquiry.roomPreference || '—'} />
              <InfoRow icon={<FileText size={14} />} label={t('common.source')} value={inquiry.source === 'GHL' ? 'CliqCRM' : inquiry.source} />
              {inquiry.assignedTo && <InfoRow icon={<UserCheck size={14} />} label={t('tasks.assignedTo')} value={inquiry.assignedTo} />}
              
              <p className="text-xs text-muted-foreground pt-2">{t('common.createdAt')}: {formatDate(inquiry.createdAt)}</p>

              <div className="flex gap-2 pt-2">
                <Button variant="outline" size="sm" className="flex-1" onClick={onStartEdit}>{t('common.edit')}</Button>
                <Button size="sm" className="flex-1" onClick={onStatusChange}>
                  <ArrowRight size={14} className="mr-1" /> Stadium wijzigen
                </Button>
              </div>
              {existingOption ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full border border-warning/40 bg-warning/10 text-warning hover:bg-warning/20"
                  onClick={() => navigate(`/reserveringen/${existingOption.id}`)}
                >
                  <CalendarPlus size={14} className="mr-1" /> Optie staat in agenda ({formatDate(existingOption.date)}) — bekijken
                </Button>
              ) : (
                <Button variant="secondary" size="sm" className="w-full" onClick={onCreateOption}>
                  <CalendarPlus size={14} className="mr-1" /> Maak optie
                </Button>
              )}
              <Button variant="ghost" size="sm" className="w-full text-muted-foreground hover:text-foreground" onClick={() => setLinkBookingsOpen(true)}>
                <Link2 size={14} className="mr-1" /> Bestaande reserveringen koppelen
              </Button>
              <LinkBookingsDialog
                open={linkBookingsOpen}
                onOpenChange={setLinkBookingsOpen}
                inquiryId={inquiry.id}
                contactId={inquiry.contactId}
                companyId={inquiry.companyId}
                onSaved={() => { refetch(); }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 mt-1 border-t border-border/60">
              <div className="space-y-2 pt-2">
              <AlertDialog open={stageDialogOpen} onOpenChange={openStageDialog}>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" className="w-full" disabled={staging}>
                    <FileText size={14} className="mr-1" /> {staging ? 'Bezig…' : 'Offerte klaarzetten'}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Offerte klaarzetten</AlertDialogTitle>
                    <AlertDialogDescription>
                      {revisie === 0
                        ? 'De offerte wordt meteen klaargezet in de offertetool met alle gegevens van deze aanvraag. Kies wie de offerte krijgt.'
                        : `De offerte wordt klaargezet in de offertetool (revisie ${nextRevisie}) met alle gegevens van deze aanvraag.`}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  {stageDialogOpen && (
                    <OfferteOntvangerPicker
                      inquiryContactId={inquiry.contactId || undefined}
                      companyId={inquiry.companyId}
                      companyName={company?.name}
                      ontvangerId={ontvangerId}
                      onOntvangerChange={setOntvangerId}
                      opNaamVan={opNaamVan}
                      onOpNaamVanChange={setOpNaamVan}
                      disabled={staging}
                    />
                  )}
                  {stageDialogOpen && (
                    <AanvangTijden
                      inquiryId={inquiry.id}
                      value={tijden}
                      onChange={setTijden}
                      onFromBookingChange={setTijdUitBoeking}
                      disabled={staging}
                    />
                  )}
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={staging}>Annuleren</AlertDialogCancel>
                    <AlertDialogAction
                      disabled={staging || !ontvangerId}
                      onClick={(e) => { e.preventDefault(); handleStageOfferte(); }}
                    >
                      {staging ? 'Bezig…' : 'Klaarzetten'}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              {revisie > 0 && (
                <p className="text-xs text-muted-foreground">
                  Revisie {String(revisie).padStart(2, '0')}
                  {inquiry.offerteGestagedOp ? ` op ${formatDateTime(inquiry.offerteGestagedOp)}` : ''}
                </p>
              )}
              </div>

              {/* Reserveringsbevestiging: pas na getekende offerte */}
              <div className="space-y-2 pt-2">
                <AlertDialog open={resDialogOpen} onOpenChange={(o) => { if (stagingRes) return; if (o) resetTijden(); setResDialogOpen(o); }}>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant={quoteAccepted ? 'default' : 'outline'}
                      size="sm"
                      className="w-full"
                      disabled={stagingRes}
                    >
                      <BadgeCheck size={14} className="mr-1" /> {stagingRes ? 'Bezig…' : 'Reserveringsbevestiging klaarzetten'}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Reserveringsbevestiging klaarzetten</AlertDialogTitle>
                      <AlertDialogDescription>
                        {quoteAccepted
                          ? `De gegevens uit de getekende offerte${signedQuote ? ` (${signedQuote.title})` : ''} worden klaargezet voor het sjabloon Reserveringsbevestiging, met ${resInfo.nummer ? `reserveringsnummer ${resInfo.nummer}` : 'een nieuw reserveringsnummer'}.`
                          : 'Er is nog geen getekende offerte voor deze aanvraag. Weet je zeker dat je de reserveringsbevestiging toch wilt klaarzetten?'}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {resDialogOpen && (
                      <AanvangTijden
                        inquiryId={inquiry.id}
                        value={tijden}
                        onChange={setTijden}
                        onFromBookingChange={setTijdUitBoeking}
                        disabled={stagingRes}
                      />
                    )}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={stagingRes}>Annuleren</AlertDialogCancel>
                      <AlertDialogAction
                        disabled={stagingRes}
                        onClick={(e) => { e.preventDefault(); handleStageReservering(); }}
                      >
                        {stagingRes ? 'Bezig…' : quoteAccepted ? 'Klaarzetten' : 'Toch klaarzetten'}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <Badge variant="secondary" className={cn('font-medium', signedQuote ? 'bg-success/15 text-success' : quoteAccepted ? 'bg-success/10 text-success' : '')}>
                    Offerte {signedQuote ? `getekend ${formatDate(signedQuote.signedAt || '')}` : quoteAccepted ? 'geaccepteerd' : 'nog niet getekend'}
                  </Badge>
                  <Badge variant="secondary" className={cn('font-medium', confirmationDocs.length ? 'bg-success/15 text-success' : '')}>
                    Bevestiging {confirmationDocs.length ? 'verzonden' : resInfo.op ? 'klaargezet' : 'nog niet klaargezet'}
                  </Badge>
                  {resInfo.nummer && <Badge variant="outline" className="font-medium">{resInfo.nummer}</Badge>}
                </div>
                {resInfo.op && (
                  <p className="text-xs text-muted-foreground">Bevestiging klaargezet op {formatDateTime(resInfo.op)}</p>
                )}
              </div>
              </div>
            </div>
          )}
        </div>

        {/* GHL Enrich button */}
        {inquiry.ghlOpportunityId && !editing && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-muted-foreground hover:text-foreground"
            disabled={enriching}
            onClick={async () => {
              setEnriching(true);
              try {
                const { data, error } = await supabase.functions.invoke('ghl-enrich-inquiry', {
                  body: { inquiry_id: inquiry.id },
                });
                if (error) throw error;
                await refetch();
                const fieldsCount = (data?.fieldsFound || []).length;
                if (data?.rateLimited && fieldsCount === 0) {
                  toast({ title: 'CliqCRM API tijdelijk niet beschikbaar', description: 'De API is even overbelast. Probeer het over een paar minuten opnieuw.', variant: 'destructive' });
                } else {
                  toast({ title: 'Formuliergegevens opgehaald', description: `${fieldsCount} velden gevonden` });
                }
              } catch (e: any) {
                toast({ title: 'Fout bij ophalen', description: e.message, variant: 'destructive' });
              } finally {
                setEnriching(false);
              }
            }}
          >
            <RefreshCw size={14} className={cn("mr-1", enriching && "animate-spin")} />
            {enriching ? (language === 'en' ? 'Fetching...' : 'Ophalen...') : (language === 'en' ? 'Fetch form data from CliqCRM' : 'Formuliergegevens ophalen uit CliqCRM')}
          </Button>
        )}

        {/* Contact card */}
        {contact && !editing && (
          <div className="rounded-xl bg-card p-5 card-shadow space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">{t('detail.contactPerson')}</h3>
              <button onClick={() => navigate(`/crm/${contact.id}`)} className="text-xs text-muted-foreground hover:text-foreground transition-colors">{t('detail.viewProfile')}</button>
            </div>
            <p className="text-sm font-medium text-foreground">{formatContactName(contact)}</p>
            {contact.email && <p className="text-xs text-muted-foreground">{contact.email}</p>}
            {(() => { const tel = ((contact as any).mobile || contact.phone || '').trim(); return tel && tel !== '—'
              ? <p className="text-xs text-muted-foreground">{tel}</p>
              : <p className="text-xs text-warning">Telefoonnummer ontbreekt</p>; })()}
          </div>
        )}
      </div>

      {/* Right: Klantinvoer / formulierdata */}
      <div className="space-y-5">
        <div className="rounded-xl bg-card p-5 card-shadow space-y-3">
          <h3 className="text-base font-bold text-foreground">{t('inquiries.customerInput')}</h3>
          
          {/* Show dedicated fields that might not be in message */}
          <div className="space-y-2">
            {inquiry.preferredDate && (
              <div className="flex items-start gap-2 text-sm">
                <span className="font-semibold text-muted-foreground min-w-[120px] shrink-0">Gewenste datum:</span>
                <span className="text-foreground">{formatDate(inquiry.preferredDate)}</span>
              </div>
            )}
            {inquiry.guestCount > 0 && (
              <div className="flex items-start gap-2 text-sm">
                <span className="font-semibold text-muted-foreground min-w-[120px] shrink-0">Aantal gasten:</span>
                <span className="text-foreground">{inquiry.guestCount}</span>
              </div>
            )}
            {inquiry.roomPreference && (
              <div className="flex items-start gap-2 text-sm">
                <span className="font-semibold text-muted-foreground min-w-[120px] shrink-0">Ruimte voorkeur:</span>
                <span className="text-foreground">{inquiry.roomPreference}</span>
              </div>
            )}
            {inquiry.budget && (
              <div className="flex items-start gap-2 text-sm">
                <span className="font-semibold text-muted-foreground min-w-[120px] shrink-0">Budget:</span>
                <span className="text-foreground">€{inquiry.budget.toLocaleString('nl-NL', { minimumFractionDigits: 2 })}</span>
              </div>
            )}
          </div>

          {/* Structured fields from message */}
          {structuredFields.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-border">
              {structuredFields.map((f, i) => (
                <div key={i} className="flex items-start gap-2 text-sm">
                  <span className="font-semibold text-muted-foreground min-w-[120px] shrink-0">{f.label}:</span>
                  <span className="text-foreground whitespace-pre-wrap">{f.value.trim()}</span>
                </div>
              ))}
            </div>
          )}
          {structuredFields.length === 0 && !freeText && !inquiry.preferredDate && !inquiry.roomPreference && (
            <p className="text-xs text-muted-foreground">{t('inquiries.noFormData')}</p>
          )}
          {freeText && (
            <div className="pt-2 border-t border-border">
              {structuredFields.length > 0 && (
                <p className="text-xs font-semibold text-muted-foreground mb-1">{t('inquiries.remarks')}</p>
              )}
              <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{freeText}</p>
            </div>
          )}
          {!inquiry.message && !inquiry.preferredDate && !inquiry.roomPreference && (
            <p className="text-xs text-muted-foreground italic">Nog geen formuliergegevens beschikbaar. {inquiry.ghlOpportunityId ? 'Gebruik de knop hiernaast om data op te halen.' : ''}</p>
          )}
        </div>

        {/* Company card */}
        {company && !editing && (
          <div className="rounded-xl bg-card p-5 card-shadow space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">{t('detail.company')}</h3>
              <button onClick={() => navigate(`/companies/${company.id}`)} className="text-xs text-muted-foreground hover:text-foreground transition-colors">{t('detail.viewCompany')}</button>
            </div>
            <p className="text-sm font-medium text-foreground">{company.name}</p>
          </div>
        )}
      </div>
    </div>
  );
}
