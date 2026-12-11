import { PrismaClient, type PaymentStatus, type Role } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import dotenv from 'dotenv'
import bcrypt from 'bcrypt'
import { calculateGstAmounts } from '../lib/domain/gst/calculate'
import { d, zero, sub } from '../lib/money'

dotenv.config()

if (process.env.NODE_ENV === 'production') {
  console.error('ERROR: Database seeding is forbidden in production environments (NODE_ENV=production).')
  process.exit(1)
}

// The seed writes rows for several organizations, so it connects as the table owner
// (MIGRATION_DATABASE_URL), not as the RLS-restricted app role in DATABASE_URL.
const connectionString = `${process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL}`
const pool = new Pool({ connectionString })
const adapter = new PrismaPg(pool)
const prisma = new PrismaClient({ adapter })

// --- Helpers ---

const getRandomInt = (min: number, max: number) => {
    return Math.floor(Math.random() * (max - min + 1)) + min;
};

const getRandomElement = <T>(arr: T[]): T => {
    return arr[Math.floor(Math.random() * arr.length)];
};

const addDays = (date: Date, days: number): Date => {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
};

// --- Data Constants ---

const COMPANY_NAMES = [
    "Acme Corp", "Globex Corporation", "Soylent Corp", "Initech",
    "Umbrella Corp", "Stark Industries", "Wayne Enterprises",
    "Cyberdyne Systems", "Massive Dynamic", "Hooli",
    "Vehement Capital", "Prestige Worldwide", "Dunder Mifflin",
    "Aperture Science", "Black Mesa"
];

const VENDOR_NAMES = [
    "Office Depot", "Tech Supplies Inc", "City Properties (Rent)",
    "Power Grid Co", "Fast Logistics", "Raw Materials Ltd",
    "ABC Consultants", "Global Internet Services", "Clean & Shine Services"
];

const EXPENSE_CATEGORIES = [
    'Raw Materials / Purchases',
    'Supplier Payments',
    'Salaries & Wages',
    'Rent / Lease',
    'Utilities',
    'Transport & Logistics',
    'Packaging & Consumables',
    'Repairs & Maintenance',
    'Marketing & Sales',
    'Statutory Dues (GST, TDS)',
    'Bank Charges',
    'Office Supplies & Admin',
    'Professional Fees',
    'Miscellaneous'
];

const CITIES = [
    "Mumbai", "Delhi", "Bengaluru", "Ahmedabad", "Hyderabad",
    "Chennai", "Kolkata", "Pune", "Jaipur", "Surat"
];

const NAMES = [
    "Rajesh Sharma", "Amit Patel", "Priya Singh", "Suresh Kumar",
    "Anita Desai", "Vikram Malhotra", "Sunita Gupta", "Rahul Verma"
];

const GST_RATES = [0, 5, 12, 18, 28];

// --- Main Seeding Logic ---

async function main() {
    console.log('Start seeding ...');

    console.log('Cleaning up old data...');
    // Cash In
    await prisma.followUp.deleteMany({});
    await prisma.receiptAllocation.deleteMany({});
    await prisma.adjustment.deleteMany({});
    await prisma.creditNote.deleteMany({});
    await prisma.receipt.deleteMany({});
    await prisma.paymentEntry.deleteMany({}); // deprecated history (P2-T2a)
    await prisma.invoice.deleteMany({});
    await prisma.customer.deleteMany({});

    // Cash Out
    await prisma.vendorPayment.deleteMany({});
    await prisma.vendorInvoice.deleteMany({});
    await prisma.expense.deleteMany({});
    await prisma.expenseCategory.deleteMany({});
    await prisma.vendor.deleteMany({});

    // Tenancy & Users
    await prisma.membership.deleteMany({});
    await prisma.organization.deleteMany({});
    await prisma.user.deleteMany({});

    console.log('Old data cleared.');

    // 0. Create Default Organization
    const defaultOrg = await prisma.organization.create({
        data: {
            id: 'org_default_001',
            name: 'Default Organization',
            timezone: 'Asia/Kolkata',
        }
    });
    const orgId = defaultOrg.id;
    console.log(`Created organization: ${defaultOrg.name} (${orgId})`);

    // 1. Create Users & Memberships
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('password123', salt);

    // Roles live on Membership (P1-T5); User.role is deprecated and left empty.
    const users: { name: string; email: string; role: Role }[] = [
        { name: 'Admin Owner', email: 'test@email.com', role: 'OWNER' },
        { name: 'Accounts Manager', email: 'accounts@msme.com', role: 'ACCOUNTS' },
        { name: 'Sales Executive', email: 'sales@msme.com', role: 'SALES' },
        { name: 'Field Collector', email: 'collector@msme.com', role: 'COLLECTOR' },
        { name: 'Company CA (read-only)', email: 'viewer@msme.com', role: 'VIEWER' },
    ];

    for (const u of users) {
        const createdUser = await prisma.user.create({
            data: { name: u.name, email: u.email, password: hashedPassword },
        });
        await prisma.membership.create({
            data: {
                organizationId: orgId,
                userId: createdUser.id,
                role: u.role,
            }
        });
    }
    console.log(`Created ${users.length} users with organization memberships.`);

    // 2. Create Customers
    const customers = [];
    for (let i = 0; i < 20; i++) {
        const isCompany = Math.random() > 0.3;
        const name = isCompany ? getRandomElement(COMPANY_NAMES) + ` ${i}` : getRandomElement(NAMES) + ` ${i}`;

        customers.push(await prisma.customer.create({
            data: {
                organizationId: orgId,
                name: name,
                email: `contact${i}@${name.replace(/\s+/g, '').replace(/[^a-zA-Z]/g, '').toLowerCase()}.com`,
                phone: `98765${getRandomInt(10000, 99999)}`,
                location: getRandomElement(CITIES),
                creditTerms: getRandomElement([15, 30, 45, 60]),
            }
        }));
    }
    console.log(`Created ${customers.length} customers.`);

    // 3. Create Invoices (Sales with GST)
    let invoiceCount = 0;
    for (const customer of customers) {
        const numInvoices = getRandomInt(3, 8);
        for (let j = 0; j < numInvoices; j++) {
            const invoiceDate = addDays(new Date(), -getRandomInt(0, 90)); // Past 3 months mainly
            const dueDate = addDays(invoiceDate, customer.creditTerms || 30);
            const today = new Date();
            const isOverdue = dueDate < today;

            // Financials
            const baseAmount = d(getRandomInt(1000, 50000));
            const gstRate = getRandomElement(GST_RATES);
            const { gstAmount, totalAmount } = calculateGstAmounts({
                amountEntered: baseAmount,
                gstRate,
                isGstInclusive: false
            });

            // Status Logic
            let status: PaymentStatus = 'UNPAID';
            let paidAmount = zero();
            const scenario = Math.random();

            if (scenario < 0.3) {
                status = 'PAID';
                paidAmount = totalAmount; // User pays full including GST
            }
            else if (scenario < 0.6) {
                status = 'UNPAID'; // overdue is computed, never stored (ADR 0003)
                paidAmount = zero();
            }
            else if (scenario < 0.7) {
                status = 'PARTIAL';
                const maxPartial = Math.max(100, Math.floor(totalAmount.toNumber() - 100));
                paidAmount = d(getRandomInt(100, maxPartial));
            }
            else {
                status = 'UNPAID'; // overdue is computed, never stored (ADR 0003)
            }

            if (paidAmount.greaterThanOrEqualTo(totalAmount)) status = 'PAID';
            else if (paidAmount.greaterThan(0)) status = 'PARTIAL';

            const invoice = await prisma.invoice.create({
                data: {
                    organizationId: orgId,
                    customerId: customer.id,
                    invoiceNo: `INV-${new Date().getFullYear()}-${getRandomInt(1000, 9999)}-${invoiceCount}`,
                    invoiceDate: invoiceDate,
                    dueDate: dueDate,

                    invoiceAmount: baseAmount,
                    gstAmount: gstAmount,
                    gstRate: gstRate,
                    isGstInclusive: false,

                    paidAmount: paidAmount,
                    outstandingAmount: sub(totalAmount, paidAmount),
                    status: status,
                }
            });
            invoiceCount++;

            if (paidAmount.greaterThan(0)) {
                // Receipt + one allocation (ledger, ADR 0012)
                const receipt = await prisma.receipt.create({
                    data: {
                        organizationId: orgId,
                        customerId: customer.id,
                        amount: paidAmount,
                        receivedOn: addDays(invoiceDate, getRandomInt(1, 10)),
                        method: getRandomElement(['UPI', 'BANK', 'CASH', 'CHEQUE']),
                        reference: `REF-${getRandomInt(10000, 99999)}`,
                        notes: "Seed payment"
                    }
                });
                await prisma.receiptAllocation.create({
                    data: { organizationId: orgId, receiptId: receipt.id, invoiceId: invoice.id, amount: paidAmount }
                });
            }

            if ((status === 'UNPAID' && isOverdue) || status === 'PARTIAL') {
                await prisma.followUp.create({
                    data: {
                        organizationId: orgId,
                        invoiceId: invoice.id,
                        followUpDate: addDays(today, getRandomInt(1, 5)),
                        method: 'CALL',
                        status: 'SCHEDULED',
                        notes: "Scheduled follow up call.",
                    }
                });
            }
        }
    }
    console.log(`Created ${invoiceCount} customer invoices.`);

    // --- CASH OUT SEEDING ---

    // 4. Create Vendors
    const vendors = [];
    for (const vName of VENDOR_NAMES) {
        vendors.push(await prisma.vendor.create({
            data: {
                organizationId: orgId,
                name: vName,
                email: `info@${vName.split(' ')[0].toLowerCase()}.com`,
                phone: `99887${getRandomInt(10000, 99999)}`,
                creditTerms: getRandomElement([15, 30, 45]),
                notes: "Prime vendor"
            }
        }));
    }
    console.log(`Created ${vendors.length} vendors.`);

    // 5. Create Expense Categories
    const categories = [];
    for (const catName of EXPENSE_CATEGORIES) {
        categories.push(await prisma.expenseCategory.create({
            data: {
                organizationId: orgId,
                name: catName,
            }
        }));
    }
    console.log(`Created ${categories.length} expense categories.`);

    // 6. Create Expenses (Immediate Cash Out)
    let expenseCount = 0;
    for (let i = 0; i < 40; i++) {
        const cat = getRandomElement(categories);
        const relatedVendor = Math.random() > 0.5 ? getRandomElement(vendors) : null;

        // Financials
        const baseAmount = d(getRandomInt(500, 15000));
        const gstRate = getRandomElement(GST_RATES);
        const { gstAmount } = calculateGstAmounts({
            amountEntered: baseAmount,
            gstRate,
            isGstInclusive: false
        });

        const isGstEligible = Math.random() < 0.8;

        await prisma.expense.create({
            data: {
                organizationId: orgId,
                categoryId: cat.id,
                vendorId: relatedVendor?.id,
                expenseDate: addDays(new Date(), -getRandomInt(0, 60)),
                amount: baseAmount,

                gstAmount: gstAmount,
                gstRate: gstRate,
                isGstInclusive: false,
                isGstEligible: isGstEligible,

                paymentMode: getRandomElement(['CASH', 'UPI', 'BANK']),
                notes: `Payment for ${cat.name}`
            }
        });
        expenseCount++;
    }
    console.log(`Created ${expenseCount} expenses.`);

    // 7. Create Vendor Invoices (Payables)
    let vendorInvoiceCount = 0;
    for (const vendor of vendors) {
        const numInvoices = getRandomInt(2, 6);

        for (let k = 0; k < numInvoices; k++) {
            const invoiceDate = addDays(new Date(), -getRandomInt(0, 90));
            const dueDate = addDays(invoiceDate, vendor.creditTerms || 30);
            const today = new Date();
            const isOverdue = dueDate < today;

            // Financials
            const baseAmount = d(getRandomInt(2000, 70000));
            const gstRate = getRandomElement(GST_RATES);
            const { gstAmount, totalAmount } = calculateGstAmounts({
                amountEntered: baseAmount,
                gstRate,
                isGstInclusive: false
            });

            const isGstEligible = Math.random() < 0.9;

            let status: PaymentStatus = 'UNPAID';
            let paidAmount = zero();
            const scenario = Math.random();

            if (scenario < 0.4) {
                status = 'PAID';
                paidAmount = totalAmount;
            } else if (scenario < 0.7) {
                status = 'UNPAID'; // overdue is computed, never stored (ADR 0003)
                paidAmount = zero();
            } else {
                status = 'PARTIAL';
                const maxPartial = Math.max(500, Math.floor(totalAmount.toNumber() - 100));
                paidAmount = d(getRandomInt(500, maxPartial));
            }

            if (paidAmount.greaterThanOrEqualTo(totalAmount)) status = 'PAID';
            else if (paidAmount.greaterThan(0)) status = 'PARTIAL';

            const vinv = await prisma.vendorInvoice.create({
                data: {
                    organizationId: orgId,
                    vendorId: vendor.id,
                    invoiceNo: `SUP-${vendor.name.substring(0, 3).toUpperCase()}-${getRandomInt(1000, 9999)}`,
                    invoiceDate: invoiceDate,
                    dueDate: dueDate,

                    invoiceAmount: baseAmount,
                    gstAmount: gstAmount,
                    gstRate: gstRate,
                    isGstInclusive: false,
                    isGstEligible: isGstEligible,

                    paidAmount: paidAmount,
                    outstandingAmount: sub(totalAmount, paidAmount),
                    status: status
                }
            });
            vendorInvoiceCount++;

            if (paidAmount.greaterThan(0)) {
                await prisma.vendorPayment.create({
                    data: {
                        organizationId: orgId,
                        vendorInvoiceId: vinv.id,
                        amount: paidAmount,
                        paymentDate: addDays(invoiceDate, getRandomInt(1, 5)),
                        method: getRandomElement(['BANK', 'UPI']),
                        reference: `TXN-${getRandomInt(100000, 999999)}`,
                        notes: "Payment to vendor"
                    }
                });
            }
        }
    }
    console.log(`Created ${vendorInvoiceCount} vendor invoices.`);

    console.log('Seeding finished.');
}

main()
    .then(async () => {
        await prisma.$disconnect()
    })
    .catch(async (e) => {
        console.error(e)
        await prisma.$disconnect()
        process.exit(1)
    })
