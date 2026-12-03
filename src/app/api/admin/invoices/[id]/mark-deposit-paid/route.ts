import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { DbInvoice } from '@/types/invoice';

// Manual override for deposits paid outside Shopify (Zelle, check, ACH, etc.) —
// the automatic path only fires from the Shopify webhook, so an invoice whose
// accepted payment methods don't include Shopify Checkout never flips on its
// own. This lets the admin confirm it by hand once the money is actually in.
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: invoice, error } = await supabaseAdmin
    .from('invoices')
    .select('*')
    .eq('id', params.id)
    .single();

  if (error || !invoice) {
    return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
  }

  const inv = invoice as DbInvoice;
  if (inv.deposit_percent == null) {
    return NextResponse.json({ error: 'This invoice is not split into a deposit and balance' }, { status: 400 });
  }
  if (inv.deposit_paid_at) {
    return NextResponse.json({ error: 'The deposit is already marked as paid' }, { status: 400 });
  }
  if (inv.status === 'paid' || inv.status === 'void') {
    return NextResponse.json({ error: `Invoice is already ${inv.status}` }, { status: 400 });
  }

  const depositPaidAt = new Date().toISOString();
  await supabaseAdmin
    .from('invoices')
    .update({ status: 'deposit_paid', deposit_paid_at: depositPaidAt })
    .eq('id', inv.id);

  await supabaseAdmin.from('invoice_events').insert({ invoice_id: inv.id, event: 'deposit_paid' });

  return NextResponse.json({ success: true, deposit_paid_at: depositPaidAt });
}
