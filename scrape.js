const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://anybanq.lk';
const BANK_CODES_URL = `${BASE_URL}/bank-codes`;
const BANKS_OUTPUT_PATH = path.join(__dirname, 'banks_seeder.json');
const BRANCHES_OUTPUT_PATH = path.join(__dirname, 'branches_seeder.json');

function parseLankaPaySystems(raw) {
    if (!raw) return [];
    const trimmed = raw.trim();
    if (!trimmed || /^none$/i.test(trimmed)) return [];
    return trimmed
        .split(/\s*(?:,|\band\b)\s*/i)
        .map(s => s.trim())
        .filter(Boolean);
}

function normalizeOptionalText(raw) {
    if (!raw) return null;
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned || /^not listed$/i.test(cleaned) || /^none( found)?$/i.test(cleaned) || cleaned === '-') {
        return null;
    }
    return cleaned;
}

(async () => {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
        console.log(`Scraping bank directory: ${BANK_CODES_URL}`);
        await page.goto(BANK_CODES_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForSelector('#bank-codes-table table tbody tr', { timeout: 15000 });

        const rawBanks = await page.evaluate(() => {
            const groups = Array.from(document.querySelectorAll('#bank-codes-table [data-filter-group]'));
            const results = [];

            for (const group of groups) {
                const h3 = group.querySelector('h3');
                const category = h3
                    ? h3.innerText.replace(/\(\s*\d+\s*\)\s*$/, '').replace(/\s+/g, ' ').trim()
                    : null;

                const rows = Array.from(group.querySelectorAll('table tbody tr'));
                for (const row of rows) {
                    const cells = Array.from(row.querySelectorAll('th, td'));
                    if (cells.length < 5) continue;

                    const nameCell = cells[0];
                    const bankCodeCell = cells[1];
                    const swiftCell = cells[2];
                    const branchCountCell = cells[3];
                    const lankapayCell = cells[4];

                    const link = nameCell.querySelector('a');
                    const branchPagePath = link ? link.getAttribute('href') : null;

                    const swiftSpans = Array.from(swiftCell.querySelectorAll('.font-mono'))
                        .map(el => el.innerText.trim())
                        .filter(Boolean);

                    results.push({
                        slug: row.id || (branchPagePath ? branchPagePath.split('/').pop() : null),
                        bank_code: bankCodeCell.innerText.trim(),
                        bank_name: nameCell.innerText.replace(/\s+/g, ' ').trim(),
                        category,
                        swift_codes: swiftSpans,
                        branch_count_raw: branchCountCell.innerText.trim(),
                        lankapay_raw: lankapayCell.innerText.replace(/\s+/g, ' ').trim(),
                        branch_page_path: branchPagePath,
                    });
                }
            }

            return results;
        });

        console.log(`Found ${rawBanks.length} institutions on ${BANK_CODES_URL}`);

        const banksData = [];
        const branchesData = [];

        for (let i = 0; i < rawBanks.length; i++) {
            const raw = rawBanks[i];
            const parsedCount = /^\d+$/.test(raw.branch_count_raw)
                ? parseInt(raw.branch_count_raw, 10)
                : null;

            const bankRecord = {
                bank_code: raw.bank_code,
                bank_name: raw.bank_name,
                slug: raw.slug,
                category: raw.category,
                swift_code: raw.swift_codes[0] || null,
                branch_count: parsedCount,
                lankapay_systems: parseLankaPaySystems(raw.lankapay_raw),
                head_office: null,
                website: null,
                hotline: null,
            };

            if (raw.branch_page_path) {
                const detailUrl = raw.branch_page_path.startsWith('http')
                    ? raw.branch_page_path
                    : `${BASE_URL}${raw.branch_page_path}`;

                console.log(`[${i + 1}/${rawBanks.length}] Scraping details & branches: ${detailUrl}`);

                try {
                    await page.goto(detailUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
                    await page.waitForSelector('table#branch-table, table', { timeout: 10000 }).catch(() => {});

                    const detailResult = await page.evaluate(() => {
                        // Extract bank metadata from <dl>
                        const meta = {
                            head_office: null,
                            website: null,
                            hotline: null,
                        };

                        const dl = document.querySelector('dl');
                        if (dl) {
                            const dts = Array.from(dl.querySelectorAll('dt'));
                            for (const dt of dts) {
                                const label = dt.innerText.trim().toLowerCase();
                                const dd = dt.nextElementSibling;
                                if (!dd || dd.tagName.toLowerCase() !== 'dd') continue;

                                if (label === 'head office') {
                                    // Format is often "Address · Phone"; keep the address portion
                                    const text = dd.innerText.replace(/\s+/g, ' ').trim();
                                    meta.head_office = text.split(/\s+·\s+/)[0].trim() || null;
                                } else if (label === 'website') {
                                    const a = dd.querySelector('a[href]');
                                    meta.website = a ? a.getAttribute('href') : dd.innerText.trim() || null;
                                } else if (label === 'hotline') {
                                    const telLink = dd.querySelector('a[href^="tel:"]');
                                    meta.hotline = telLink
                                        ? telLink.innerText.replace(/\s+/g, ' ').trim()
                                        : dd.innerText.split(/\s+·\s+/)[0].replace(/\s+/g, ' ').trim() || null;
                                }
                            }
                        }

                        // Extract branch table rows
                        const table = document.querySelector('table#branch-table') || document.querySelector('table');
                        if (!table) {
                            return { meta, branches: [] };
                        }

                        const headers = Array.from(table.querySelectorAll('thead th'))
                            .map(th => th.innerText.trim().toLowerCase());

                        const colIdx = {
                            code: headers.findIndex(h => h.includes('code')),
                            branch: headers.findIndex(h => h.includes('branch')),
                            district: headers.findIndex(h => h.includes('district')),
                            address: headers.findIndex(h => h.includes('address')),
                            phone: headers.findIndex(h => h.includes('phone') || h.includes('tel')),
                        };

                        // Fallback to standard 5-column layout if headers differ
                        if (colIdx.code === -1) colIdx.code = 0;
                        if (colIdx.branch === -1) colIdx.branch = 1;
                        if (colIdx.district === -1) colIdx.district = 2;
                        if (colIdx.address === -1) colIdx.address = 3;
                        if (colIdx.phone === -1) colIdx.phone = 4;

                        const rows = Array.from(table.querySelectorAll('tbody tr'));
                        const branches = rows.map(row => {
                            const cells = Array.from(row.querySelectorAll('th, td'));
                            if (cells.length < 2) return null;

                            const getCellText = (idx) => {
                                if (idx < 0 || idx >= cells.length) return '';
                                return cells[idx].innerText.trim();
                            };

                            const phoneRaw = getCellText(colIdx.phone);
                            const phoneLines = phoneRaw
                                .split(/\r?\n/)
                                .map(line => line.trim())
                                .filter(Boolean);

                            return {
                                branch_code: getCellText(colIdx.code),
                                branch_name: getCellText(colIdx.branch).replace(/\s+/g, ' ').trim(),
                                district: getCellText(colIdx.district),
                                address: getCellText(colIdx.address).replace(/\r?\n/g, ', '),
                                phone: phoneLines.join(', '),
                            };
                        }).filter(Boolean);

                        return { meta, branches };
                    });

                    bankRecord.head_office = normalizeOptionalText(detailResult.meta.head_office);
                    bankRecord.website = normalizeOptionalText(detailResult.meta.website);
                    bankRecord.hotline = normalizeOptionalText(detailResult.meta.hotline);

                    if (detailResult.branches.length > 0) {
                        bankRecord.branch_count = detailResult.branches.length;
                    }

                    for (const br of detailResult.branches) {
                        branchesData.push({
                            bank_code: bankRecord.bank_code,
                            bank_name: bankRecord.bank_name,
                            branch_code: br.branch_code,
                            branch_name: br.branch_name,
                            district: normalizeOptionalText(br.district),
                            address: normalizeOptionalText(br.address),
                            phone: normalizeOptionalText(br.phone),
                        });
                    }

                    await page.waitForTimeout(300);
                } catch (err) {
                    console.error(`Failed to scrape ${detailUrl}:`, err.message);
                }
            }

            banksData.push(bankRecord);
        }

        fs.writeFileSync(BANKS_OUTPUT_PATH, JSON.stringify(banksData, null, 2), 'utf-8');
        fs.writeFileSync(BRANCHES_OUTPUT_PATH, JSON.stringify(branchesData, null, 2), 'utf-8');

        console.log(`\nDone!`);
        console.log(`Saved ${banksData.length} banks to ${BANKS_OUTPUT_PATH}`);
        console.log(`Saved ${branchesData.length} branches to ${BRANCHES_OUTPUT_PATH}`);
    } finally {
        await browser.close();
    }
})();
