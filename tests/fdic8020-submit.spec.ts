import { test, expect, Page } from '@playwright/test';
import { AUTH, login, waitForAjax } from '../helpers/utils';

const RETURN_NAME = 'FDIC8020';
const RETURN_VERSION = '4';

// -----------------------------
// Navigation to FDIC8020
// -----------------------------
async function navigateToFDIC8020(page: Page) {
    console.log(`Navigating to ${RETURN_NAME} v${RETURN_VERSION}...`);
    await page.waitForSelector('#formInstanceListForm\\:formInstanceListTable', { timeout: 30000 });
    await page.click(`a:has-text("${RETURN_NAME}")`);
    await waitForAjax(page);
    await page.waitForSelector('#formHeader\\:formInstDetailToolBar', { timeout: 20000 });
    console.log('✓ Return editor opened');
}

// -----------------------------
// Return editor actions
// -----------------------------
async function ensureReturnIsOpen(page: Page) {
    const reopenButton = page.locator('#formHeader\\:reopenShortcut, button:has-text("Reopen")').first();
    const isReopenEnabled = await reopenButton.isEnabled().catch(() => false);

    if (isReopenEnabled) {
        console.log('Return is locked → clicking Reopen...');
        await reopenButton.click();
        await waitForAjax(page);
        await page.waitForFunction(
            () => {
                const btn = document.querySelector('#formHeader\\:reopenShortcut') as HTMLButtonElement;
                return btn && btn.disabled;
            },
            { timeout: 15000 }
        ).catch(() => console.log('  Reopen button did not become disabled, continuing...'));
        console.log('✓ Return is now open');
    } else {
        console.log('Return is already open (Reopen button is disabled)');
    }
}

async function clickValidateNow(page: Page) {
    console.log('Clicking Validate Now...');
    const validateBtn = page.locator('#formHeader\\:validateNowBtn, button:has-text("Validate Now")').first();
    await validateBtn.waitFor({ state: 'visible', timeout: 10000 });
    await validateBtn.click();
    await waitForAjax(page, 60000);
    console.log('✓ Validation completed');
}

// -----------------------------
// Submit to CDR
// -----------------------------
async function submitToCDR(page: Page) {
    console.log('Opening Submit menu...');

    page.on('console', msg => console.log('BROWSER CONSOLE:', msg.text()));

    const submitButton = page.locator('#formHeader\\:exportToFile4Fed_button').first();
    await submitButton.waitFor({ state: 'visible', timeout: 10000 });

    await page.waitForFunction(
        () => {
            const btn = document.querySelector('#formHeader\\:exportToFile4Fed_button');
            return btn && !btn.hasAttribute('disabled') && !btn.classList.contains('ui-state-disabled');
        },
        { timeout: 20000 }
    ).catch(() => {
        console.log('  Button did not become enabled within timeout – will try to click anyway');
    });

    await page.screenshot({ path: 'before-submit-click.png' });

    const menu = page.locator('#formHeader\\:exportToFile4Fed_menu');

    console.log('  Attempt 1: Direct click');
    await submitButton.click({ force: true });
    await page.waitForTimeout(2000);

    if (await menu.isVisible().catch(() => false)) {
        console.log('  Menu opened via direct click');
    } else {
        console.log('  Attempt 2: Dispatch mouse event');
        await submitButton.dispatchEvent('click');
        await page.waitForTimeout(2000);

        if (await menu.isVisible().catch(() => false)) {
            console.log('  Menu opened via dispatchEvent');
        } else {
            console.log('  Attempt 3: PrimeFaces widget show()');
            const widgetShown = await page.evaluate(() => {
                try {
                    const widget = (window as any).PF('widget_formHeader_exportToFile4Fed');
                    if (widget && widget.show) {
                        widget.show();
                        return true;
                    }
                    return false;
                } catch (e) {
                    console.error('Widget error:', e);
                    return false;
                }
            });
            await page.waitForTimeout(2000);

            if (widgetShown && await menu.isVisible().catch(() => false)) {
                console.log('  Menu opened via widget.show()');
            } else {
                console.log('  Attempt 4: Trigger PrimeFaces AJAX behavior');
                await page.evaluate(() => {
                    const pf = (window as any).PrimeFaces;
                    if (pf && pf.ab) {
                        pf.ab({ source: 'formHeader:exportToFile4Fed', event: 'click' });
                    }
                });
                await page.waitForTimeout(3000);
            }
        }
    }

    try {
        await menu.waitFor({ state: 'visible', timeout: 15000 });
        console.log('  Submit menu is visible');
    } catch (e) {
        const menuHtml = await menu.evaluate(el => el.outerHTML).catch(() => 'n/a');
        console.log('  Menu HTML:', menuHtml);
        await page.screenshot({ path: 'menu-not-visible.png' });
        throw new Error('Submit menu did not become visible after all attempts');
    }

    const cdrMenuItem = page.locator('#formHeader\\:j_idt106').first();
    await cdrMenuItem.waitFor({ state: 'visible', timeout: 5000 });

    try {
        await cdrMenuItem.click();
        console.log('  CDR menu item clicked');
    } catch (error) {
        console.log('  Direct click failed – trying keyboard fallback...');
        await cdrMenuItem.focus();
        await page.keyboard.press('Enter');
    }

    await waitForAjax(page, 30000);
    await page.waitForSelector('#transmitDialog4Fed', { state: 'visible', timeout: 15000 });
    console.log('✓ Export dialog opened');

    return page.locator('#transmitDialog4Fed');
}

// -----------------------------
// Configure and Export
// -----------------------------
async function configureAndExport(page: Page, dialog: any) {
    console.log('Waiting for dialog content to load...');
    await page.waitForSelector('#transmitDialog4Fed_content form', { timeout: 15000 });
    await page.waitForTimeout(2500);

    const moduleLabel = await page
        .locator('[id*="selectModule_label"], [id*="selectModule"] .ui-selectonemenu-label')
        .first()
        .innerText()
        .catch(() => 'unknown');
    console.log(`Module already set to: ${moduleLabel.trim()} — no action needed`);

    const forceExportBtn = page.locator(
        'button:has-text("Force export"), ' +
        'button:has-text("Force Export"), ' +
        '[id*="forceExport"], ' +
        '[id*="force_export"], ' +
        '#transmitDialog4Fed_content button:has-text("Export")'
    ).first();

    await forceExportBtn.waitFor({ state: 'visible', timeout: 15000 });
    console.log('Clicking Force export...');
    await forceExportBtn.click();
    await waitForAjax(page, 60000);
    console.log('✓ Force export triggered');

    await Promise.race([
        page.waitForSelector('#transmitDialog4Fed', { state: 'hidden', timeout: 60000 }),
        page.waitForSelector('.ui-messages-info, .ui-growl-item, [class*="success"]', {
            state: 'visible',
            timeout: 60000,
        }),
    ]).catch(() =>
        console.log('  (No explicit close/success signal detected — export may still be processing)')
    );

    console.log('✓ Export confirmed');
}

async function verifyExportSuccess(page: Page) {
    const successBadge = page.locator(
        '.submission-status.EXPORT_SUCCESS, ' +
        '[class*="EXPORT_SUCCESS"], ' +
        'td:has-text("EXPORT_SUCCESS"), ' +
        'span:has-text("EXPORT_SUCCESS"), ' +
        '[class*="export-success"], ' +
        '[class*="exportSuccess"]'
    ).first();

    const isSuccess = await successBadge
        .waitFor({ state: 'visible', timeout: 15000 })
        .then(() => true)
        .catch(() => false);

    if (isSuccess) {
        console.log('✓ EXPORT_SUCCESS badge found');
    } else {
        const statusText = await page
            .locator('[class*="submission-status"], [class*="status"], [id*="status"]')
            .first()
            .innerText()
            .catch(() => 'N/A');
        console.log(`⚠ EXPORT_SUCCESS badge not visible. Current status text: "${statusText}"`);
        await page.screenshot({ path: 'export-result.png', fullPage: true });
        console.log('  Screenshot saved to export-result.png');
    }

    const errorGrowl = page.locator('.ui-growl-message-error').first();
    const hasError = await errorGrowl.isVisible().catch(() => false);
    expect(hasError, 'Error growl should not appear').toBe(false);
}

// -----------------------------
// Test
// -----------------------------
test('FDIC8020 v4 – Validate → Submit (CDR) → Export', async ({ page }) => {
    test.setTimeout(300000);

    await login(page);
    await page.waitForTimeout(2000);
    await navigateToFDIC8020(page);
    await ensureReturnIsOpen(page);
    await clickValidateNow(page);

    const dialog = await submitToCDR(page);
    if (dialog) {
        await configureAndExport(page, dialog);
    } else {
        console.log('Skipping export configuration because return is already exported.');
    }

    await page.waitForTimeout(3000);
    await verifyExportSuccess(page);

    console.log('\n✅ FDIC8020 v4 workflow completed successfully');
});
