import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { AUTH, login } from '../helpers/utils';

const ORIGINAL_TEMPLATE_PATH = 'C:/test/PRA_007_PRA109_v1_20190830_scaled.xlsx';
const TARGET_COLUMN = 'of which: bonuses/discretionary';
const EXCEL_SHEET = 'PRA109P1';
const EXCEL_CELL = 'E9';

// -----------------------------
// Utilities
// -----------------------------

function readExcelValue(filePath: string, sheet: string, cell: string): number {
    const workbook = XLSX.readFile(filePath);
    const ws = workbook.Sheets[sheet];
    if (!ws) throw new Error(`Sheet "${sheet}" not found`);
    const c = ws[cell];
    if (!c || typeof c.v !== 'number') throw new Error(`Cell "${cell}" is empty or not a number`);
    console.log(`✓ Excel ${cell} = ${c.v}`);
    return c.v;
}

// -----------------------------
// Navigation
// -----------------------------

async function goToReturnsList(page) {
    const body = await page.textContent('body').catch(() => '');
    if (body.includes('Job Status') && body.includes('Workflow')) return;

    const back = page.locator('a:has-text("Back"), button:has-text("Back")').first();
    if (await back.count() > 0) {
        await back.click();
    } else {
        await page.goto(`${AUTH.baseUrl}/reporter.xhtml`);
    }
    await page.waitForSelector('#formInstanceListForm\\:formInstanceListTable', { timeout: 30000 });
    console.log('✓ Returns list loaded');
}

async function activatePage1(page): Promise<boolean> {
    for (let i = 0; i < 8; i++) {
        const tab = page.locator('span.pageContent:has-text("Page 1")').first();
        if (await tab.count() === 0) { await page.waitForTimeout(2000); continue; }
        await tab.click();
        await page.waitForTimeout(2500);
        const text = (await page.locator('#formInstContentForm table').first().textContent().catch(() => '')).toLowerCase();
        if ((text.includes('operational costs') || text.includes('bonuses')) && !text.includes('basis of reporting')) {
            console.log('✓ Page 1 active');
            return true;
        }
        await page.waitForTimeout(1500);
    }
    await page.screenshot({ path: 'debug-page1-failed.png' });
    return false;
}

async function openPRA109(page) {
    await goToReturnsList(page);
    await page.waitForTimeout(2000);

    const selectors = [
        '#formInstanceListForm\\:formInstanceListTable\\:0\\:selectButton',
        'tr:has-text("PRA109") button',
        'a:has-text("PRA109")',
        'td:has-text("PRA109")'
    ];
    let link = null;
    for (const sel of selectors) {
        link = page.locator(sel).first();
        if (await link.count() > 0) { console.log(`✓ Found PRA109 via: ${sel}`); break; }
    }
    if (!link || await link.count() === 0) throw new Error('PRA109 link not found');

    await link.click();
    await page.locator('button:has-text("Adjustments")').first().waitFor({ state: 'visible', timeout: 30000 });
    console.log('✓ Return editor loaded');
    await page.waitForTimeout(2000);

    if (!await activatePage1(page)) throw new Error('Could not activate Page 1');
    await page.locator('#formInstContentForm table').first().waitFor({ state: 'visible', timeout: 15000 });
}

// -----------------------------
// State Reading
// -----------------------------

async function getAmount(page, columnName: string): Promise<number> {
    const target = columnName.replace(/\s+/g, ' ').toLowerCase().trim();
    const table = page.locator('#formInstContentForm table').first();
    const rows = table.locator('tr');
    const rowCount = await rows.count();

    let colIdx = -1;
    for (let r = 0; r < rowCount && colIdx === -1; r++) {
        const cells = rows.nth(r).locator('th, td');
        const count = await cells.count();
        for (let c = 0; c < count; c++) {
            const text = ((await cells.nth(c).textContent()) || '').replace(/\s+/g, ' ').toLowerCase().trim();
            if (text.includes(target)) { colIdx = c; break; }
        }
    }
    if (colIdx === -1) throw new Error(`Column "${columnName}" not found`);

    const inputIdx = colIdx + 1;
    const dataRows = table.locator('tbody tr');
    const dataCount = await dataRows.count();
    for (let i = 0; i < dataCount; i++) {
        const inputs = dataRows.nth(i).locator('input[type="text"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])');
        if (await inputs.count() > inputIdx) {
            const val = await inputs.nth(inputIdx).inputValue();
            const amount = parseFloat(val.replace(/[^\d.-]/g, ''));
            console.log(`✓ Amount: ${amount}`);
            return isNaN(amount) ? 0 : amount;
        }
    }
    return 0;
}

async function getEdition(page): Promise<number> {
    const selects = page.locator('select');
    const count = await selects.count();
    for (let i = 0; i < count; i++) {
        const text = await selects.nth(i).evaluate((el: HTMLSelectElement) =>
            el.options[el.selectedIndex]?.text.trim() ?? ''
        );
        if (text.includes('#')) {
            const match = text.match(/#(\d+)/);
            if (match) {
                const edition = parseInt(match[1], 10);
                console.log(`✓ Edition: ${edition}`);
                return edition;
            }
        }
    }
    const options = page.locator('option');
    const optCount = await options.count();
    for (let i = 0; i < optCount; i++) {
        const selected = await options.nth(i).evaluate((el: HTMLOptionElement) => el.selected);
        if (selected) {
            const text = await options.nth(i).evaluate(el => el.textContent?.trim() ?? '');
            const match = text.match(/#(\d+)/);
            if (match) return parseInt(match[1], 10);
        }
    }
    throw new Error('Edition number not found');
}

async function getState(page): Promise<{ amount: number; edition: number }> {
    const amount = await getAmount(page, TARGET_COLUMN);
    const edition = await getEdition(page);
    return { amount, edition };
}

async function getStateAfterImport(page): Promise<{ amount: number; edition: number }> {
    if (!await activatePage1(page)) console.warn('⚠ Could not confirm Page 1 after import');
    return getState(page);
}

// -----------------------------
// Import Logic
// -----------------------------

async function openImportDialog(page) {
    await page.locator('button:has-text("Adjustments")').first().click();
    await page.locator('#formHeader\\:adjust_menu').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#formHeader\\:adjust_menu a:has-text("Import adjustments")').first().click();
    console.log('✓ Import dialog opened');
}

async function runImport(page, optionName: string) {
    const dialog = page.locator('.ui-dialog:visible:has-text("Import file")').first();

    if (!fs.existsSync(ORIGINAL_TEMPLATE_PATH)) throw new Error(`File not found: ${ORIGINAL_TEMPLATE_PATH}`);
    await dialog.locator('input[type="file"]').setInputFiles(ORIGINAL_TEMPLATE_PATH);

    await expect(dialog.locator('label:has-text("Replace return")')).toBeVisible({ timeout: 60000 });
    await dialog.locator(`label:has-text("${optionName}")`).first().click();
    console.log(`✓ Selected: ${optionName}`);
    await page.waitForTimeout(500);

    const scaled = dialog.locator('label:has-text("Scaled")').first();
    if (await scaled.count() > 0) await scaled.click();
    const disableSum = dialog.locator('label:has-text("Disable summing rules")').first();
    if (await disableSum.count() > 0) await disableSum.click();

    const importBtn = dialog.locator('button:has-text("Import"):visible').first();
    await expect(importBtn).toBeEnabled({ timeout: 10000 });
    await importBtn.click();
    console.log('✓ Import clicked');

    await page.waitForTimeout(2000);
    const errorDialog = page.locator('.ui-dialog:visible:has-text("We have encountered an error!")').first();
    if (await errorDialog.count() > 0) {
        const msg = await errorDialog.textContent();
        await errorDialog.locator('button:has-text("OK")').first().click();
        throw new Error(`Import error: ${msg}`);
    }
    const confirm = page.locator('.ui-dialog:visible button:has-text("Confirm")').first();
    if (await confirm.count() > 0) {
        await confirm.click();
        console.log('✓ Confirmed overwrite');
    }
    const importDialogEl = page.locator('.ui-dialog:visible:has-text("Import file")').first();
    if (await importDialogEl.count() > 0) {
        await importDialogEl.waitFor({ state: 'detached', timeout: 30000 });
    }
    await page.waitForTimeout(5000);
    console.log('✓ Import complete');
}

// -----------------------------
// Tests
// -----------------------------

async function testReplace(page, excelValue: number) {
    console.log('\n=== TEST: Replace return ===');
    const before = await getState(page);
    console.log(`Before: edition=${before.edition}, amount=${before.amount}`);

    await openImportDialog(page);
    await runImport(page, 'Replace return');

    await expect(async () => {
        const tab = page.locator('span.pageContent:has-text("Page 1")').first();
        if (await tab.count() > 0) { await tab.click(); await page.waitForTimeout(800); }
        expect(await getEdition(page)).toBeGreaterThan(before.edition);
    }).toPass({ timeout: 60000 });

    const after = await getStateAfterImport(page);
    console.log(`After: edition=${after.edition}, amount=${after.amount}`);

    expect(after.edition > before.edition, 'Edition did not increase').toBeTruthy();
    expect(after.amount === excelValue, `Amount should be ${excelValue}, got ${after.amount}`).toBeTruthy();

    await goToReturnsList(page);
    return after.edition > before.edition && after.amount === excelValue;
}

async function testAdd(page, excelValue: number) {
    console.log('\n=== TEST: Add to values ===');
    const before = await getState(page);
    const expected = before.amount + excelValue;
    console.log(`Before: edition=${before.edition}, amount=${before.amount}, expected=${expected}`);

    await openImportDialog(page);
    await runImport(page, 'Add to values');

    const after = await getStateAfterImport(page);
    console.log(`After: edition=${after.edition}, amount=${after.amount}`);

    expect(after.edition === before.edition, `Edition should not change (was ${before.edition}, got ${after.edition})`).toBeTruthy();
    expect(after.amount === expected, `Amount should be ${expected}, got ${after.amount}`).toBeTruthy();

    await goToReturnsList(page);
    return after.edition === before.edition && after.amount === expected;
}

async function testOverwrite(page, excelValue: number) {
    console.log('\n=== TEST: Overwrite values ===');
    const before = await getState(page);
    console.log(`Before: edition=${before.edition}, amount=${before.amount}`);

    await openImportDialog(page);
    await runImport(page, 'Overwrite values');

    const after = await getStateAfterImport(page);
    console.log(`After: edition=${after.edition}, amount=${after.amount}`);

    expect(after.edition === before.edition, `Edition should not change (was ${before.edition}, got ${after.edition})`).toBeTruthy();
    expect(after.amount === excelValue, `Amount should be ${excelValue}, got ${after.amount}`).toBeTruthy();

    await goToReturnsList(page);
    return after.edition === before.edition && after.amount === excelValue;
}

// -----------------------------
// Main
// -----------------------------

test('PRA109 Import options: Replace / Add / Overwrite', async ({ page }) => {
    test.setTimeout(600000);

    const excelValue = readExcelValue(ORIGINAL_TEMPLATE_PATH, EXCEL_SHEET, EXCEL_CELL);
    console.log(`Excel value: ${excelValue}`);

    await login(page);

    await openPRA109(page);
    const replaceOk = await testReplace(page, excelValue);
    await page.waitForTimeout(8000);

    await openPRA109(page);
    const addOk = await testAdd(page, excelValue);
    await page.waitForTimeout(8000);

    await openPRA109(page);
    const overwriteOk = await testOverwrite(page, excelValue);

    console.log('\n' + '='.repeat(60));
    console.log('RESULTS');
    console.log('='.repeat(60));
    console.log(`Replace return:   ${replaceOk   ? '✅ PASSED' : '❌ FAILED'}`);
    console.log(`Add to values:    ${addOk       ? '✅ PASSED' : '❌ FAILED'}`);
    console.log(`Overwrite values: ${overwriteOk ? '✅ PASSED' : '❌ FAILED'}`);
    console.log('='.repeat(60));

    expect(replaceOk,   'Replace scenario failed').toBeTruthy();
    expect(addOk,       'Add scenario failed').toBeTruthy();
    expect(overwriteOk, 'Overwrite scenario failed').toBeTruthy();
});
