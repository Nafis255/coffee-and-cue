import { test, expect, type Page } from '@playwright/test';

const API_URL = process.env.E2E_API_URL ?? 'http://localhost:3001';
const POS_URL = process.env.E2E_POS_URL ?? 'http://localhost:5176';
const WEB_URL = process.env.E2E_WEB_URL ?? 'http://localhost:5177';

async function ensureAdminLoggedIn(page: Page) {
  await page.goto('/admin');
  const passwordBtn = page.getByRole('button', { name: /Masuk dengan Email & Kata Sandi/i });
  if (await passwordBtn.isVisible().catch(() => false)) {
    await passwordBtn.click();
  }
  await expect(page.getByText('Dashboard Pemilik').first()).toBeVisible();
}

test.describe('Coffee & Cue Makassar — Full E2E Suite & 5 Momen "Wow" Demo (PRD §16 / TDD §9.4)', () => {
  test('1. API Health, P1 Halaman Depan & P2 Struk Digital QR (Demo + Toggle 80mm/58mm)', async ({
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
    await expect(page.getByText('Lihat Menu').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Panel Pengelola' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Terminal Kasir POS' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Repositori GitHub' })).toBeVisible();

    // P2 Demo Receipt via footer CTA + 80mm/58mm toggle
    await page.getByRole('button', { name: 'Contoh Struk QR' }).click();
    await expect(page).toHaveURL(/\/r\/demo$/);
    await expect(page.getByText('Sari Dewi')).toBeVisible();
    await expect(page.getByText('Sesi Meja Biliar (B1)')).toBeVisible();
    await expect(page.getByText('PBJT Makanan & Minuman')).toBeVisible();
    await expect(page.getByText('PBJT Hiburan Biliar')).toBeVisible();
    await page.getByRole('button', { name: '58mm' }).click();
    await page.getByRole('button', { name: '80mm' }).click();
  });

  test('2. Momen Wow #1: Transaksi Kasir POS saat Offline -> Sinkronisasi Online -> Muncul di Struk QR Live & Admin', async ({
    page,
    context,
    request,
  }) => {
    // Mint a dedicated fresh POS device token so repeated E2E runs always start cleanly at seq=1
    const adminLoginRes = await request.post(`${API_URL}/api/v1/auth/login`, {
      data: { email: 'andi@coffeecue.id', password: 'CoffeeCue2026!' },
    });
    expect(adminLoginRes.status()).toBe(200);
    const { token: adminToken } = (await adminLoginRes.json()) as { token: string };

    const regDeviceRes = await request.post(`${API_URL}/api/v1/auth/devices`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { name: `Tab Kasir E2E ${Date.now()}` },
    });
    expect(regDeviceRes.status()).toBe(201);
    const { deviceToken } = (await regDeviceRes.json()) as { deviceToken: string };

    await page.goto(POS_URL);
    await expect(page.getByRole('button', { name: /Sari Dewi/i })).toBeVisible();

    // Go completely offline BEFORE PIN login, shift open, order creation & cash settlement!
    await context.setOffline(true);
    try {
      await page.getByRole('button', { name: /Sari Dewi/i }).click();
      for (const digit of ['3', '3', '4', '4']) {
        await page.getByRole('button', { name: digit, exact: true }).click();
      }
      const enterBtn = page.getByRole('button', { name: /Masuk Kasir/i });
      if (await enterBtn.isVisible().catch(() => false)) {
        await enterBtn.click();
      }

      const openShiftBtn = page.getByRole('button', { name: /Buka Shift & Masuk Kasir/i });
      await expect(openShiftBtn.or(page.getByText('Keranjang masih kosong'))).toBeVisible();
      if (await openShiftBtn.isVisible().catch(() => false)) {
        await openShiftBtn.click();
      }
      await expect(page.getByText('Keranjang masih kosong')).toBeVisible();

      await page.getByText('Velvet Palm Espresso Latte').first().click();
      await page.getByRole('button', { name: /Bayar Sekarang/i }).click();

      // K6 Cash settlement while offline
      await page.getByRole('button', { name: /Uang Pas/i }).click();
      await page.getByRole('button', { name: /Selesaikan Pembayaran/i }).click();
      await expect(page.getByText('Pembayaran Lunas')).toBeVisible();

      const receiptLink = page.getByRole('link', { name: /Buka Struk Digital/i });
      const receiptToken = (await receiptLink.getAttribute('data-receipt-token'))?.trim() ?? '';
      expect(receiptToken.length).toBeGreaterThanOrEqual(8);

      await page.getByRole('button', { name: /Pesanan Baru|Kembali ke Menu/i }).click();

      // Pair fresh device activation code in K9 while still offline (opened via Antrean pill), then restore network and push outbox
      await page.getByRole('button', { name: /Antrean \(|Perlu Cek \(/i }).click();
      await expect(page.getByText(/Status Sinkronisasi Data/i)).toBeVisible();

      const managerSettingsBtn = page.getByRole('button', {
        name: /Pengaturan Perangkat \(Khusus Manajer\)/i,
      });
      if (await managerSettingsBtn.isVisible()) {
        await managerSettingsBtn.click();
      }

      const tokenField = page.getByPlaceholder(/Tempel kode aktivasi kasir/i);
      await tokenField.fill(deviceToken);
      await page.getByRole('button', { name: 'Simpan Kode' }).click();

      // F-19: Replacing an already-configured device token requires Manager/Owner PIN authorization
      const pinModalInput = page.getByPlaceholder(/Masukkan PIN Manajer/i);
      if (await pinModalInput.isVisible().catch(() => false)) {
        await pinModalInput.fill('1122');
        await page.getByRole('button', { name: /Setujui/i }).click();
      }

      await context.setOffline(false);
      await page.getByRole('button', { name: /Sinkronkan Sekarang/i }).click();

      await expect
        .poll(
          async () => {
            const res = await request.get(`${API_URL}/api/v1/public/receipts/${receiptToken}`);
            return res.status();
          },
          { timeout: 15_000 }
        )
        .toBe(200);

      // Verify synced receipt renders live on Public P2 Digital Receipt
      await page.goto(`${WEB_URL}/r/${receiptToken}`);
      await expect(page.getByText('Velvet Palm Espresso Latte').first()).toBeVisible();
      await expect(page.getByText('Sari Dewi').first()).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test('3. Admin Login Email+Password (A1) -> Dashboard Pemilik (A2) Perbandingan H-7', async ({
    page,
  }) => {
    await ensureAdminLoggedIn(page);
    await expect(page.getByText('Lantai Biliar').first()).toBeVisible();
    await expect(page.getByText('Statistik Pendapatan').first()).toBeVisible();
    await expect(page.getByText('Kesehatan HPP').first()).toBeVisible();
    await expect(page.getByText(/vs hari sama minggu lalu/i).first()).toBeVisible();
  });

  test('4. Editor Resep Live HPP (A4) & Meja Biliar Garis Waktu Tarif 24 Jam (A8)', async ({
    page,
  }) => {
    await ensureAdminLoggedIn(page);

    await page.getByRole('button', { name: 'Menu & Resep', exact: true }).click();
    await page.getByRole('tab', { name: 'Editor Resep & HPP', exact: true }).click();
    await expect(page.getByText(/Editor Resep/i).first()).toBeVisible();
    await expect(page.getByText(/Margin/i).first()).toBeVisible();

    await page.getByRole('button', { name: 'Meja & Tarif', exact: true }).click();
    await expect(page.getByText(/Meja & Tarif/i).first()).toBeVisible();
    await expect(page.getByText(/10:00/i).first()).toBeVisible();
  });

  test('5. Laporan Heatmap Jam Ramai & Pajak PBJT (A9), Riwayat Pesanan (A10), dan Log Aktivitas (A11)', async ({
    page,
  }) => {
    await ensureAdminLoggedIn(page);

    // A9 Heatmap Jam Ramai (RPT-06) + Monthly Tax (RPT-08)
    await page.getByRole('button', { name: 'Laporan', exact: true }).click();
    await expect(page.getByText(/Jam Ramai Pesanan/i).first()).toBeVisible();
    await page.getByRole('button', { name: 'Pajak PBJT Bulanan', exact: true }).click();
    await expect(page.getByText(/Rekap Pajak Bulanan PBJT/i).first()).toBeVisible();

    // A10 Order History + Live Receipt link
    await page.getByRole('button', { name: 'Riwayat Pesanan', exact: true }).click();
    await expect(page.getByText(/Riwayat Pesanan/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Struk QR' }).first()).toBeVisible();

    // A11 Activity Logs
    await page.getByRole('button', { name: 'Log Aktivitas', exact: true }).click();
    await expect(page.getByText(/Log Aktivitas Sistem/i).first()).toBeVisible();
  });
});
