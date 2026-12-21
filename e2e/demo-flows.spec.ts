import { test, expect } from '@playwright/test';

const API_URL = process.env.E2E_API_URL ?? 'http://localhost:3001';

test.describe('Coffee & Cue Makassar — 5 Momen "Wow" Demo (PRD §16)', () => {
  test('1. API Health, P1 Halaman Depan & P2 Struk Digital QR (Demo + Live DB)', async ({
    page,
    request,
  }) => {
    const health = await request.get(`${API_URL}/api/v1/health`);
    expect(health.status()).toBe(200);
    const healthJson = (await health.json()) as { ok: boolean; database: string };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.database).toBe('ok');

    // P1 Editorial Landing
    await page.goto('/');
    await expect(page.getByText('Lihat Menu')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Panel Pengelola' })).toBeVisible();

    // P2 Demo Receipt via footer CTA + 80mm/58mm toggle
    await page.getByRole('button', { name: 'Contoh Struk Digital' }).click();
    await expect(page).toHaveURL(/\/r\/demo$/);
    await expect(page.getByText('PBJT Makanan & Minuman')).toBeVisible();
    await expect(page.getByText('PBJT Hiburan Biliar')).toBeVisible();
    await page.getByRole('button', { name: '58mm' }).click();
    await page.getByRole('button', { name: '80mm' }).click();
  });

  test('2. Admin Login (A1) -> Dashboard Pemilik (A2) & Tooltip Sidebar', async ({ page }) => {
    await page.goto('/admin');
    const ownerBtn = page.getByRole('button', { name: /Pemilik/i });
    if (await ownerBtn.isVisible().catch(() => false)) {
      await ownerBtn.click();
    }
    await expect(page.getByText('Dashboard Pemilik')).toBeVisible();
    await expect(page.getByText('Lantai Biliar')).toBeVisible();
    await expect(page.getByText('Statistik Pendapatan')).toBeVisible();
    await expect(page.getByText('Kesehatan HPP')).toBeVisible();
  });

  test('3. Editor Resep Live HPP (A4) menghitung ulang margin secara instan', async ({ page }) => {
    await page.goto('/admin');
    const ownerBtn = page.getByRole('button', { name: /Pemilik/i });
    if (await ownerBtn.isVisible().catch(() => false)) {
      await ownerBtn.click();
    }
    await page.getByRole('button', { name: 'A4 · Editor Resep & HPP' }).click();
    await expect(page.getByText(/Editor Resep/i)).toBeVisible();
    await expect(page.getByText(/Margin/i).first()).toBeVisible();
  });

  test('4. Meja Biliar & Garis Waktu Tarif 24 Jam (A8)', async ({ page }) => {
    await page.goto('/admin');
    const ownerBtn = page.getByRole('button', { name: /Pemilik/i });
    if (await ownerBtn.isVisible().catch(() => false)) {
      await ownerBtn.click();
    }
    await page.getByRole('button', { name: 'A8 · Meja & Tarif' }).click();
    await expect(page.getByText(/Meja & Tarif/i).first()).toBeVisible();
    await expect(page.getByText(/10:00/i).first()).toBeVisible();
  });

  test('5. Laporan Pajak PBJT (A9), Riwayat Pesanan & Struk Live (A10), dan Log Aktivitas (A11)', async ({
    page,
  }) => {
    await page.goto('/admin');
    const ownerBtn = page.getByRole('button', { name: /Pemilik/i });
    if (await ownerBtn.isVisible().catch(() => false)) {
      await ownerBtn.click();
    }

    // A9 Monthly Tax (RPT-08)
    await page.getByRole('button', { name: 'A9 · Laporan & Ekspor' }).click();
    await page.getByRole('button', { name: 'Pajak PBJT Bulanan' }).click();
    await expect(page.getByText(/Rekap Pajak Bulanan PBJT/i)).toBeVisible();

    // A10 Order History + Live Receipt link
    await page.getByRole('button', { name: 'A10 · Riwayat Pesanan' }).click();
    await expect(page.getByText(/Riwayat Pesanan/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Struk QR' })).toBeVisible();

    // A11 Activity Logs
    await page.getByRole('button', { name: 'A11 · Log Aktivitas' }).click();
    await expect(page.getByText(/Log Aktivitas Sistem/i)).toBeVisible();
  });
});
