import { createClient } from "@supabase/supabase-js";

/**
 * Supabase browser client (safe with anon key).
 * Requires Vercel env vars:
 *  - NEXT_PUBLIC_SUPABASE_URL
 *  - NEXT_PUBLIC_SUPABASE_ANON_KEY
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "Missing Supabase env vars. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel."
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

/* ================================
   DB TYPES
================================ */
export type DbWoodType = {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
};

export type DbItemType = {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
};

export type DbProduct = {
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  description: string | null;
  price_cents: number;
  buy_url: string | null;
  image_url: string | null;
  size_label: string | null;
  dimensions: string | null;
  weight_lbs: number | null;
  is_in_stock: boolean;
  wood_type_id: string | null;
  item_type_id: string | null;
};
export type DbProductWithRelations = DbProduct & {
  wood_types?: Pick<DbWoodType, "id" | "name"> | null;
  item_types?: Pick<DbItemType, "id" | "name"> | null;
};

/* ================================
   AUTH / ADMIN
================================ */
export async function checkIsAdmin(): Promise<boolean> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) return false;

  const email = userData.user?.email;
  if (!email) return false;

  const { data, error } = await supabase
    .from("admin_allowlist")
    .select("email")
    .eq("email", email)
    .single();

  return !error && !!data;
}

/* ================================
   WOOD TYPES
================================ */
export async function fetchWoodTypes(): Promise<DbWoodType[]> {
  const { data, error } = await supabase
    .from("wood_types")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) throw error;
  return (data ?? []) as DbWoodType[];
}

export async function createWoodType(data: {
  name: string;
  sort_order: number;
  is_active: boolean;
}): Promise<void> {
  const { error } = await supabase.from("wood_types").insert(data);
  if (error) throw error;
}

export async function updateWoodType(
  id: string,
  updates: Partial<Pick<DbWoodType, "name" | "sort_order" | "is_active">>
): Promise<void> {
  const { error } = await supabase.from("wood_types").update(updates).eq("id", id);
  if (error) throw error;
}

export async function deleteWoodType(id: string): Promise<void> {
  const { error } = await supabase.from("wood_types").delete().eq("id", id);
  if (error) throw error;
}

/* ================================
   ITEM TYPES
================================ */
export async function fetchItemTypes(): Promise<DbItemType[]> {
  const { data, error } = await supabase
    .from("item_types")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) throw error;
  return (data ?? []) as DbItemType[];
}

export async function createItemType(data: {
  name: string;
  sort_order: number;
  is_active: boolean;
}): Promise<void> {
  const { error } = await supabase.from("item_types").insert(data);
  if (error) throw error;
}

export async function updateItemType(
  id: string,
  updates: Partial<Pick<DbItemType, "name" | "sort_order" | "is_active">>
): Promise<void> {
  const { error } = await supabase.from("item_types").update(updates).eq("id", id);
  if (error) throw error;
}

export async function deleteItemType(id: string): Promise<void> {
  const { error } = await supabase.from("item_types").delete().eq("id", id);
  if (error) throw error;
}

/* ================================
   PRODUCTS (optional helpers)
   If your admin/products page expects these, they’re ready.
================================ */
export async function fetchProducts(): Promise<DbProduct[]> {
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as DbProduct[];
}

export async function createProduct(data: {
  name: string;
  description?: string | null;
  price_cents?: number;
  buy_url?: string | null;
  image_url?: string | null;
  image_urls: string[] | null;
  size_label?: string | null;
  weight_lbs?: number | null;
  is_in_stock?: boolean;
  wood_type_id?: string | null;
  item_type_id?: string | null;
}): Promise<void> {
  const payload = {
    price_cents: 0,
    is_in_stock: true,
    ...data,
  };

  const { error } = await supabase.from("products").insert(payload);
  if (error) throw error;
}

export async function updateProduct(
  id: string,
  updates: Partial<{
    name: string;
    description: string | null;
    materials: string | null;
    dimensions: string | null;
    weight_text: string | null;
    care: string | null;

    price_cents: number;
    buy_url: string | null;

    image_url: string | null;
    image_urls: string[] | null;

    size_label: string | null;
    weight_lbs: number | null;

    is_in_stock: boolean;
    wood_type_id: string | null;
    item_type_id: string | null;
  }>
): Promise<void> {
  const { error } = await supabase.from("products").update(updates).eq("id", id);
  if (error) throw error;
}


export async function deleteProduct(id: string): Promise<void> {
  const { error } = await supabase.from("products").delete().eq("id", id);
  if (error) throw error;
}
/* ================================
   INVOICES
================================ */
import type { DbInvoice, DbInvoiceEvent, DbInvoiceFolder, DbInvoiceItem, DbInvoiceReceipt, DbInvoiceWithItems } from '@/types/invoice';

type InvoiceItemRow = Pick<DbInvoiceItem, 'description' | 'unit' | 'qty' | 'rate_cents' | 'sort_order'>;

export async function fetchInvoices(): Promise<DbInvoice[]> {
  const { data, error } = await supabase
    .from('invoices')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as DbInvoice[];
}

export async function fetchInvoiceWithItems(id: string): Promise<DbInvoiceWithItems | null> {
  const { data, error } = await supabase
    .from('invoices')
    .select('*, invoice_items(*)')
    .eq('id', id)
    .single();

  if (error) return null;
  return data as DbInvoiceWithItems;
}

export async function createInvoiceWithItems(
  invoiceFields: Partial<DbInvoice>,
  items: InvoiceItemRow[]
): Promise<DbInvoice> {
  const { data: invoice, error } = await supabase
    .from('invoices')
    .insert(invoiceFields)
    .select()
    .single();
  if (error) throw error;

  if (items.length > 0) {
    const rows = items.map((it) => ({ ...it, invoice_id: invoice.id }));
    const { error: itemsError } = await supabase.from('invoice_items').insert(rows);
    if (itemsError) throw itemsError;
  }

  return invoice as DbInvoice;
}

export async function updateInvoiceWithItems(
  id: string,
  invoiceFields: Partial<DbInvoice>,
  items: InvoiceItemRow[]
): Promise<void> {
  const { error } = await supabase.from('invoices').update(invoiceFields).eq('id', id);
  if (error) throw error;

  // Replace all line items wholesale — simplest correct approach at this item count.
  const { error: delError } = await supabase.from('invoice_items').delete().eq('invoice_id', id);
  if (delError) throw delError;

  if (items.length > 0) {
    const rows = items.map((it) => ({ ...it, invoice_id: id }));
    const { error: insError } = await supabase.from('invoice_items').insert(rows);
    if (insError) throw insError;
  }
}

export async function deleteInvoice(id: string): Promise<void> {
  const { error } = await supabase.from('invoices').delete().eq('id', id);
  if (error) throw error;
}

export async function moveInvoiceToFolder(id: string, folderId: string | null): Promise<void> {
  const { error } = await supabase.from('invoices').update({ folder_id: folderId }).eq('id', id);
  if (error) throw error;
}

/* ================================
   INVOICE FOLDERS
================================ */
export async function fetchInvoiceFolders(): Promise<DbInvoiceFolder[]> {
  const { data, error } = await supabase.from('invoice_folders').select('*').order('sort_order');
  if (error) throw error;
  return (data ?? []) as DbInvoiceFolder[];
}

export async function createInvoiceFolder(name: string, color: string): Promise<DbInvoiceFolder> {
  const { data: existing } = await supabase.from('invoice_folders').select('sort_order').order('sort_order', { ascending: false }).limit(1);
  const nextSort = (existing?.[0]?.sort_order ?? -1) + 1;
  const { data, error } = await supabase.from('invoice_folders').insert({ name, color, sort_order: nextSort }).select().single();
  if (error) throw error;
  return data as DbInvoiceFolder;
}

export async function renameInvoiceFolder(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('invoice_folders').update({ name }).eq('id', id);
  if (error) throw error;
}

export async function deleteInvoiceFolder(id: string): Promise<void> {
  // Invoices in this folder fall back to "Unsorted" (folder_id = NULL) via ON DELETE SET NULL.
  const { error } = await supabase.from('invoice_folders').delete().eq('id', id);
  if (error) throw error;
}

/* ================================
   INVOICE RECEIPTS
================================ */
export async function fetchInvoiceReceipts(invoiceId: string): Promise<DbInvoiceReceipt[]> {
  const { data, error } = await supabase
    .from('invoice_receipts')
    .select('*')
    .eq('invoice_id', invoiceId)
    .order('receipt_date', { ascending: false });
  if (error) throw error;
  return (data ?? []) as DbInvoiceReceipt[];
}

export async function createInvoiceReceipt(
  invoiceId: string,
  fields: { vendor: string | null; amount_cents: number; receipt_date: string; note: string | null; file_url: string | null }
): Promise<DbInvoiceReceipt> {
  const { data, error } = await supabase
    .from('invoice_receipts')
    .insert({ invoice_id: invoiceId, ...fields })
    .select()
    .single();
  if (error) throw error;
  return data as DbInvoiceReceipt;
}

export async function deleteInvoiceReceipt(id: string): Promise<void> {
  const { error } = await supabase.from('invoice_receipts').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchInvoiceEvents(invoiceId: string): Promise<DbInvoiceEvent[]> {
  const { data, error } = await supabase
    .from('invoice_events')
    .select('*')
    .eq('invoice_id', invoiceId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as DbInvoiceEvent[];
}

export async function fetchInvoiceSignature(invoiceId: string) {
  const { data, error } = await supabase
    .from('invoice_signatures')
    .select('*')
    .eq('invoice_id', invoiceId)
    .order('signed_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return null;
  return data;
}

export async function uploadProductImage(file: File) {
  const fileExt = file.name.split('.').pop();
  const fileName = `${crypto.randomUUID()}.${fileExt}`;
  const filePath = `products/${fileName}`;

  const { error: uploadError } = await supabase.storage
    .from('product-images')
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadError) throw uploadError;

  const { data } = supabase.storage
    .from('product-images')
    .getPublicUrl(filePath);

  return data.publicUrl;
}
