import { createStableContext } from '@/lib/stableContext';
import { useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { pushToGHL } from '@/lib/ghlSync';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { capitalizeWords, normalizeCompanyName } from '@/lib/utils';
import { parseCrmGroup } from '@/lib/formatters';
import { fetchAllRows, debounce } from '@/lib/fetchAllRows';


export type ClientKind = 'bedrijf' | 'particulier' | 'familie';
export const CLIENT_KIND_LABELS: Record<ClientKind, string> = { bedrijf: 'Bedrijf', particulier: 'Particulier', familie: 'Familie' };

export interface Company {
  id: string;
  displayNumber?: string;
  name: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: string;
  notes?: string;
  ghlCompanyId?: string;
  kvk?: string;
  city?: string;
  postcode?: string;
  country?: string;
  customerNumber?: string;
  crmGroup?: string;
  btwNumber?: string;
  /** Particulier: dit "bedrijf" is een privépersoon. */
  isPrivate?: boolean;
  /** Soort klantkaart: bedrijf, particulier (1 persoon) of familie (meerdere personen). */
  clientKind?: ClientKind;
  createdAt: string;
}

import type { SyncOutcome } from '@/lib/ghlSync';

export interface AddCompanyResult {
  outcome: SyncOutcome | null;
  companyId: string | null;
}

interface CompaniesContextType {
  companies: Company[];
  loading: boolean;
  addCompany: (company: Omit<Company, 'id' | 'createdAt'>) => Promise<AddCompanyResult>;
  updateCompany: (company: Company) => Promise<SyncOutcome>;
  deleteCompany: (id: string) => Promise<void>;
  refetch: () => Promise<void>;
}

const CompaniesContext = createStableContext<CompaniesContextType | null>('CompaniesContext', null);

export function CompaniesProvider({ children }: { children: ReactNode }) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const { toast } = useToast();

  const fetchCompanies = useCallback(async () => {
    if (!user) return;
    const { rows: allRows, error } = await fetchAllRows({
      table: 'companies',
      columns: 'id, display_number, name, email, phone, website, address, notes, ghl_company_id, kvk, city, postcode, country, customer_number, crm_group, btw_number, is_private, client_kind, created_at',
      orderBy: 'name',
    });
    if (error) {
      toast({ title: 'Fout bij laden bedrijven', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }


    setCompanies(allRows.map((c: any) => ({
        id: c.id,
        displayNumber: c.display_number ? c.display_number.replace(/^BED-/, '#') : undefined,
        name: c.name,
        email: c.email || undefined,
        phone: c.phone || undefined,
        website: c.website || undefined,
        address: c.address || undefined,
        notes: c.notes || undefined,
        ghlCompanyId: c.ghl_company_id || undefined,
        kvk: c.kvk || undefined,
        city: c.city || undefined,
        postcode: c.postcode || undefined,
        country: c.country || undefined,
        customerNumber: c.customer_number || undefined,
        crmGroup: parseCrmGroup(c.crm_group) || undefined,
        btwNumber: c.btw_number || undefined,
        isPrivate: c.is_private === true,
        clientKind: (c.client_kind as ClientKind) || (c.is_private ? 'particulier' : 'bedrijf'),
        createdAt: c.created_at?.split('T')[0] || '',
      })));
    setLoading(false);
  }, [user, toast]);

  useEffect(() => { fetchCompanies(); }, [fetchCompanies]);

  useEffect(() => {
    if (!user) return;
    const debouncedRefetch = debounce(() => { fetchCompanies(); }, 400);
    const channel = supabase
      .channel('companies-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'companies' }, () => {
        debouncedRefetch();
      })
      .subscribe();
    return () => { debouncedRefetch.cancel(); supabase.removeChannel(channel); };
  }, [user, fetchCompanies]);


  const addCompany = useCallback(async (company: Omit<Company, 'id' | 'createdAt'>): Promise<AddCompanyResult> => {
    if (!user) return { outcome: null, companyId: null };
    const { data, error } = await (supabase as any).from('companies').insert({
      user_id: user.id,
      name: normalizeCompanyName(company.name),
      email: company.email || null,
      phone: company.phone || null,
      website: company.website || null,
      address: company.address || null,
      notes: company.notes || null,
      ghl_company_id: company.ghlCompanyId || null,
      kvk: company.kvk || null,
      city: company.city || null,
      postcode: company.postcode || null,
      country: company.country || null,
      customer_number: company.customerNumber || null,
      crm_group: company.crmGroup || null,
      btw_number: company.btwNumber || null,
      is_private: company.isPrivate === true || company.clientKind === 'particulier' || company.clientKind === 'familie',
      client_kind: company.clientKind || (company.isPrivate ? 'particulier' : 'bedrijf'),
      pending_outbound_sync: true,
      last_local_edit_at: new Date().toISOString(),
    }).select().single();
    if (error) {
      toast({ title: 'Fout bij aanmaken bedrijf', description: error.message, variant: 'destructive' });
      return { outcome: null, companyId: null };
    }
    if (data) {
      const result = await pushToGHL('push-company', { company: data }, {
        entityType: 'company', entityId: data.id, actionType: 'create',
      });
      return { outcome: result.outcome, companyId: data.id };
    }
    return { outcome: null, companyId: null };
  }, [user, toast]);

  const updateCompany = useCallback(async (company: Company): Promise<SyncOutcome> => {
    const normalizedName = normalizeCompanyName(company.name);
    const updatedCompany = { ...company, name: normalizedName };

    // Optimistic update: instantly reflect changes in UI
    setCompanies((prev) => prev.map((c) => c.id === company.id ? updatedCompany : c));

    const nowIso = new Date().toISOString();

    // Update local DB AND mark as pending so background sync can't overwrite
    const { error } = await (supabase as any).from('companies').update({
      name: normalizedName,
      email: company.email || null,
      phone: company.phone || null,
      website: company.website || null,
      address: company.address || null,
      notes: company.notes || null,
      ghl_company_id: company.ghlCompanyId || null,
      kvk: company.kvk || null,
      city: company.city || null,
      postcode: company.postcode || null,
      country: company.country || null,
      customer_number: company.customerNumber || null,
      crm_group: company.crmGroup || null,
      btw_number: company.btwNumber || null,
      is_private: company.isPrivate === true || company.clientKind === 'particulier' || company.clientKind === 'familie',
      client_kind: company.clientKind || (company.isPrivate ? 'particulier' : 'bedrijf'),
      pending_outbound_sync: true,
      last_local_edit_at: nowIso,
      last_sync_error: null,
    }).eq('id', company.id);

    if (error) {
      // Rollback optimistic update on failure
      setCompanies((prev) => prev.map((c) => c.id === company.id ? company : c));
      toast({ title: 'Fout bij bijwerken bedrijf', description: error.message, variant: 'destructive' });
      return 'error';
    }

    // Await the GHL push so the caller can show an honest result.
    const result = await pushToGHL('push-company', { company: {
      id: company.id,
      name: normalizedName,
      email: company.email || null,
      phone: company.phone || null,
      website: company.website || null,
      address: company.address || null,
      city: company.city || null,
      postcode: company.postcode || null,
      country: company.country || null,
      ghl_company_id: company.ghlCompanyId || null,
    }}, {
      entityType: 'company', entityId: company.id, actionType: 'update',
    });
    return result.outcome;
  }, [toast]);

  const deleteCompany = useCallback(async (id: string) => {
    // GHL first: delete from GHL before local DB
    const { data: existing } = await (supabase as any).from('companies').select('ghl_company_id').eq('id', id).single();
    if (existing?.ghl_company_id) {
      await pushToGHL('delete-company', { ghl_company_id: existing.ghl_company_id }, {
        entityType: 'company', entityId: id, actionType: 'delete',
      });
    }
    const { error } = await (supabase as any).from('companies').delete().eq('id', id);
    if (error) {
      toast({ title: 'Fout bij verwijderen bedrijf', description: error.message, variant: 'destructive' });
    }
  }, [toast]);

  return (
    <CompaniesContext.Provider value={{ companies, loading, addCompany, updateCompany, deleteCompany, refetch: fetchCompanies }}>
      {children}
    </CompaniesContext.Provider>
  );
}

export function useCompaniesContext() {
  const ctx = useContext(CompaniesContext);
  if (!ctx) throw new Error('useCompaniesContext must be used within CompaniesProvider');
  return ctx;
}
