/**
 * Shared helpers for the legal page seed scripts (seed-privacy-policies.js, seed-terms-conditions.js).
 * Writes into food_page_contents, the same records the admin panel edits under Pages & Social Media.
 *
 * Flags: (none) = dry run, --write = fill only empty keys, --write --force = overwrite existing content.
 */
import { connectDB, disconnectDB } from '../src/config/db.js';
import { FoodPageContent } from '../src/modules/food/admin/models/pageContent.model.js';
import { FoodBusinessSettings } from '../src/modules/food/admin/models/businessSettings.model.js';

// Same conversion as Frontend/src/modules/Food/utils/legalContentFormat.js (plainTextToLegalHtml),
// so the admin editor shows the text back exactly as written.
const escapeHtml = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const inline = (s) => String(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

export const toHtml = (plain) => {
    const out = [];
    let inList = false;
    const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
    for (const raw of String(plain).replace(/\r\n/g, '\n').split('\n')) {
        const t = raw.trim();
        if (!t) { closeList(); out.push('<p><br></p>'); continue; }
        const h = t.match(/^(#{1,3})\s+(.*)$/);
        if (h) {
            closeList();
            const tag = `h${h[1].length}`;
            const cls = tag === 'h1' ? 'bg-amber-100/70 px-2 py-1 rounded-md inline-block'
                : tag === 'h2' ? 'bg-amber-100/50 px-2 py-0.5 rounded-md inline-block'
                    : 'bg-amber-100/30 px-2 py-0.5 rounded-md inline-block';
            out.push(`<${tag}><span class="${cls}">${inline(escapeHtml(h[2]))}</span></${tag}>`);
            continue;
        }
        const b = t.match(/^[-*]\s+(.*)$/);
        if (b) {
            if (!inList) { out.push('<ul>'); inList = true; }
            out.push(`<li>${inline(escapeHtml(b[1]))}</li>`);
            continue;
        }
        closeList();
        out.push(`<p>${inline(escapeHtml(t))}</p>`);
    }
    closeList();
    return out.join('');
};

export const contactBlock = (c, heading = 'Contact Us / Grievance Officer') => `## ${heading}
For any questions, requests or complaints, contact our Grievance Officer:
- **Company:** ${c.company}
- **Email:** ${c.email}
- **Phone:** ${c.phone}${c.address ? `\n- **Address:** ${c.address}` : ''}

We will try to respond within 30 days.`;

/** buildPages(contact) -> [{ key, title, body }] */
export const runLegalSeed = async (buildPages) => {
    const WRITE = process.argv.includes('--write');
    const FORCE = process.argv.includes('--force');
    try {
        await connectDB();
        const bs = (await FoodBusinessSettings.findOne().lean()) || {};
        const phone = bs.supportPhone || [bs.phone?.countryCode, bs.phone?.number].filter(Boolean).join(' ');
        const c = {
            company: bs.companyName || 'Eatiefy',
            email: bs.supportEmail || bs.email || '',
            phone: phone || '',
            address: [...String(bs.address || '').split('\n'), bs.state, bs.pincode]
                .map((s) => String(s || '').trim().replace(/\s+/g, ' ').replace(/\s+,/g, ','))
                .filter(Boolean).join(', '),
            state: String(bs.state || '').trim()
        };
        console.log('Contact details from Business Setup:', c);

        for (const p of buildPages(c)) {
            const existing = await FoodPageContent.findOne({ key: p.key }).lean();
            const hasContent = Boolean(existing?.legal?.content?.trim());
            const status = hasContent
                ? `HAS CONTENT (${existing.legal.content.length} chars, title "${existing.legal.title}")`
                : 'empty';
            if (!WRITE) { console.log(`[dry-run] ${p.key}: ${status}`); continue; }
            if (hasContent && !FORCE) { console.log(`[skip] ${p.key}: ${status} - use --force to overwrite`); continue; }
            await FoodPageContent.findOneAndUpdate(
                { key: p.key },
                { $set: { key: p.key, legal: { title: p.title, content: toHtml(p.body) }, updatedByRole: 'ADMIN' } },
                { upsert: true }
            );
            console.log(`[written] ${p.key} (${hasContent ? 'overwrote existing' : 'was empty'})`);
        }
        await disconnectDB();
    } catch (err) {
        console.error(err);
        try { await disconnectDB(); } catch { /* ignore */ }
        process.exit(1);
    }
};
