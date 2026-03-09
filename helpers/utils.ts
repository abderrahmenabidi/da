import { Page } from '@playwright/test';

export const AUTH = {
    baseUrl: 'http://10.98.70.19:8080/agilereporter',
    username: 'abderrahmen',
    password: 'password',
};

export async function login(page: Page): Promise<void> {
    await page.goto(AUTH.baseUrl);
    await page.fill('input[type="text"]', AUTH.username);
    await page.fill('input[type="password"]', AUTH.password);
    await page.click('button:has-text("Login")');
    await page.waitForURL(/reporter\.xhtml/, { timeout: 15000 });
    console.log('✓ Logged in');
}

export async function waitForAjax(page: Page, timeout = 30000): Promise<void> {
    await page.locator('#ajaxstatusDlg_modal').waitFor({ state: 'hidden', timeout }).catch(() => {});
    await page.locator('#ajaxstatusDlg_modal').waitFor({ state: 'detached', timeout }).catch(() => {});
}
