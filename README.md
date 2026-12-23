# bank-scraper

A Node.js web scraper built with [Playwright](https://playwright.dev/) that extracts Sri Lankan bank, financial institution, and branch details from [anybanq.lk](https://anybanq.lk/bank-codes) into structured JSON files for database seeders.

## Features

- Scrapes the full directory of institutions from `https://anybanq.lk/bank-codes`, grouped by category (e.g. `Licensed commercial banks`, `Licensed specialised banks`, `Licensed finance companies`, `Co-operative banks`, `Central bank`, `Other participants`).
- Visits each institution's detail page to collect head office address, website, hotline, and full branch listings.
- Parses LankaPay clearing systems (e.g. `CEFTS`, `SLIPS`, `CITS`) into string arrays and normalizes missing/placeholder fields (`"Not listed"`, `"None"`, `"None found"`, `"-"`) to `null`.
- Outputs formatted JSON datasets directly to `banks_seeder.json` and `branches_seeder.json`.

## Project Structure

```text
bank-scraper/
├── scrape.js              # Playwright scraper script
├── package.json           # Dependencies and npm scripts
├── banks_seeder.json      # Generated institutions dataset
├── branches_seeder.json   # Generated branches dataset
└── README.md
```

## Prerequisites

- [Node.js](https://nodejs.org/) (CommonJS compatible)
- npm

## Installation

Install dependencies and ensure Playwright's Chromium browser is available:

```bash
npm install
npx playwright install chromium
```

## Usage

Run the scraper:

```bash
npm run scrape
```

Or run directly with Node:

```bash
node scrape.js
```

The script launches headless Chromium, scrapes the directory and all institution detail pages (with a `300ms` delay between detail page requests), and overwrites `banks_seeder.json` and `branches_seeder.json` in the project root.

## Output Format

### `banks_seeder.json`

Array of institution objects (currently 66 records):

```json
{
  "bank_code": "7463",
  "bank_name": "Amana Bank PLC",
  "slug": "amana-bank",
  "category": "Licensed commercial banks",
  "swift_code": "AMNALKLX",
  "branch_count": 34,
  "lankapay_systems": [
    "CEFTS",
    "SLIPS",
    "CITS"
  ],
  "head_office": "No.365, 365 1/1, 365 2/1, 365 3/1, Galle Road, Colombo03.",
  "website": "https://www.amanabank.lk",
  "hotline": "+94 11 7 756 756"
}
```

| Field | Type | Description |
| --- | --- | --- |
| `bank_code` | `string` | Numeric bank/institution code |
| `bank_name` | `string` | Official institution name |
| `slug` | `string \| null` | Row ID or URL slug from `anybanq.lk` |
| `category` | `string \| null` | Institution category from directory group heading |
| `swift_code` | `string \| null` | Primary SWIFT/BIC code |
| `branch_count` | `number \| null` | Number of scraped branches (or directory count if none scraped) |
| `lankapay_systems` | `string[]` | Supported LankaPay systems (`CEFTS`, `SLIPS`, `CITS`, etc.) |
| `head_office` | `string \| null` | Head office address |
| `website` | `string \| null` | Official website URL |
| `hotline` | `string \| null` | Customer service hotline |

### `branches_seeder.json`

Array of branch objects (currently 4,119 records):

```json
{
  "bank_code": "7463",
  "bank_name": "Amana Bank PLC",
  "branch_code": "001",
  "branch_name": "Head Office",
  "district": "Colombo",
  "address": "No.365, 365 1/1, 365 2/1, 365 3/1, Galle Road, Colombo03.",
  "phone": "011 775 6261, 011 775 6264"
}
```

| Field | Type | Description |
| --- | --- | --- |
| `bank_code` | `string` | Parent bank/institution code |
| `bank_name` | `string` | Parent bank/institution name |
| `branch_code` | `string` | Branch code |
| `branch_name` | `string` | Branch name |
| `district` | `string \| null` | District name |
| `address` | `string \| null` | Branch street address (multi-line addresses joined with `, `) |
| `phone` | `string \| null` | Branch phone number(s) (multiple lines joined with `, `) |

## License

ISC
