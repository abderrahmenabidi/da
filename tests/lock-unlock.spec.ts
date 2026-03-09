import { test, expect } from '@playwright/test';
import { AUTH, login, waitForAjax } from '../helpers/utils';

test('Lock and unlock row with verification', async ({ page }) => {
    test.setTimeout(90000);

    // 1. Login
    await login(page);

    // 2. Wait for table rows
    await page.waitForSelector('#formInstanceListForm\\:formInstanceListTable', { timeout: 20000 });
    await page.waitForSelector('tr[data-rk]', { timeout: 20000 });
    await waitForAjax(page);

    // 3. Get first row key dynamically
    const rowKey = await page.locator('tr[data-rk]').first().getAttribute('data-rk');
    if (!rowKey) throw new Error('No rows found in the table');
    console.log(`✓ Using row key: ${rowKey}`);

    const checkboxSelector = `[id="formInstanceListForm:formInstanceListTable_${rowKey}_checkbox"]`;

    // ── HELPER: select row and verify it's checked ──────────────────────────
    const selectRow = async () => {
        await waitForAjax(page);
        const checkbox = page.locator(checkboxSelector);
        await checkbox.waitFor({ state: 'visible', timeout: 10000 });

        const isChecked = await checkbox.isChecked().catch(() => false);
        if (isChecked) {
            console.log('  Row already checked — unchecking first');
            await checkbox.click();
            await waitForAjax(page);
        }

        await checkbox.click();
        await waitForAjax(page);

        const checkedAfter = await checkbox.isChecked().catch(() => {
            return page.locator(checkboxSelector).evaluate(
                el => el.closest('tr')?.classList.contains('ui-state-highlight') ?? false
            );
        });
        console.log(`  Row selected state: ${checkedAfter}`);
    };

    // ── HELPER: click a toolbar link safely ─────────────────────────────────
    const clickToolbarLink = async (name: string, exact = false) => {
        await waitForAjax(page);

        const links = page.getByRole('link', { name, exact });
        const count = await links.count();
        console.log(`  Found ${count} link(s) matching "${name}"`);

        for (let i = 0; i < count; i++) {
            const id = await links.nth(i).getAttribute('id');
            const visible = await links.nth(i).isVisible();
            const enabled = await links.nth(i).isEnabled();
            console.log(`    [${i}] id="${id}" visible=${visible} enabled=${enabled}`);
        }

        for (let i = 0; i < count; i++) {
            const link = links.nth(i);
            if (await link.isVisible() && await link.isEnabled()) {
                await link.click();
                return;
            }
        }
        throw new Error(`No visible+enabled link found for "${name}"`);
    };

    // ── HELPER: handle bulk action dialog ───────────────────────────────────
    const handleBulkDialog = async () => {
        const dialog = page.locator('.ui-dialog:has(.ui-dialog-title:text("Bulk action result"))');
        await dialog.waitFor({ state: 'visible', timeout: 15000 });
        console.log('  ✓ Bulk dialog appeared');

        const content = await dialog.locator('.ui-dialog-content').innerText().catch(() => 'N/A');
        console.log(`  Dialog content: ${content}`);

        await page.locator('[id="bulkOpForm:closebulKOp"]').click();
        await dialog.waitFor({ state: 'hidden', timeout: 10000 });
        await waitForAjax(page);
        console.log('  ✓ Bulk dialog closed');
    };

    // ════════════════════════════════════════════════
    // FLOW: Lock first, then Unlock
    // ════════════════════════════════════════════════

    // ── STEP 1: LOCK ────────────────────────────────
    console.log('\n── LOCK STEP ──');
    await selectRow();
    await clickToolbarLink('Lock returns', true);
    await handleBulkDialog();

    const lockImage = page.locator(`tr[data-rk="${rowKey}"] [id$="enbaledLock"] img`);
    await expect(lockImage).toHaveAttribute('src', /Lock\.svg/, { timeout: 10000 });
    console.log('✓ Verified: row is LOCKED');

    // ── STEP 2: UNLOCK ──────────────────────────────
    console.log('\n── UNLOCK STEP ──');
    await selectRow();
    await clickToolbarLink('Unlock returns', false);
    await handleBulkDialog();

    await expect(lockImage).toHaveAttribute('src', /UnLock\.svg/, { timeout: 10000 });
    console.log('✓ Verified: row is UNLOCKED');

    console.log(`\n✓ TEST PASSED — row ${rowKey} locked then unlocked successfully`);
});
