import { requirePagePermission } from '@/lib/auth/guard';
import VendorInvoiceForm from './VendorInvoiceForm';

export default async function NewVendorInvoicePage() {
  const auth = await requirePagePermission('payable:create')

  const { db } = auth;
  const vendors = await db.vendor.findMany({
    orderBy: { name: 'asc' },
  });

  return (
    <div className="p-6 max-w-xl">
      <h1 className="text-2xl font-bold mb-4">Add Vendor Invoice</h1>
      <VendorInvoiceForm vendors={vendors} />
    </div>
  );
}