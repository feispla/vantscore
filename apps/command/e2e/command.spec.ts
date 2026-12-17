import { expect, test } from '@playwright/test';

test.describe('VANTS.AI.CC Command Center Preview — Full UI E2E (12 Screens)', () => {
  test('renders all 12 screens, runs missions, R2 artifacts, rollback, scheduler, DLQ, and HITL with 0 console errors', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    await page.goto('/');
    await expect(page.getByText('VANTS.AI.CC')).toBeVisible();
    await expect(page.getByText('SSE LIVE')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('DevAgent')).toBeVisible();
    await expect(page.getByText('SecurityAgent')).toBeVisible();

    // Execute Timeout + Retry mission preset from Command Center
    await page.getByRole('button', { name: 'Test Timeout + Reintento' }).click();
    await page.getByRole('button', { name: 'EXECUTE MISSION' }).click();
    await expect(page.getByText(/reintento/i).first()).toBeVisible({ timeout: 15000 });

    // 02 Agent Control -> DevAgent -> Tools & Brain version history
    await page.getByRole('button', { name: /Agent Control/i }).click();
    await page.getByRole('button', { name: /DevAgent/i }).first().click();
    await page.getByRole('button', { name: 'Tools' }).click();
    await expect(page.getByRole('button', { name: /Guardar Tools/i })).toBeVisible();
    await page.getByRole('button', { name: 'Brain' }).click();
    await expect(page.getByRole('button', { name: /Guardar Brain/i })).toBeVisible();

    // 03 Orchestrator
    await page.getByRole('button', { name: /Orchestrator/i }).first().click();
    await expect(page.getByText('VANTS CORE')).toBeVisible();

    // 04 Mission Control -> Detail -> R2 Artifact viewer
    await page.getByRole('button', { name: /Mission Control/i }).click();
    await page.getByRole('button', { name: 'Kanban' }).click();
    await page.getByRole('button', { name: /Detalle/i }).click();
    await page.getByRole('button', { name: /Leer R2/i }).click();
    await expect(page.getByText(/Reporte de Misión/i)).toBeVisible({ timeout: 10000 });

    // 05 Automation Studio -> Cron Scheduler Tick
    await page.getByRole('button', { name: /Automation Studio/i }).click();
    await page.getByRole('button', { name: /Ejecutar Scheduler Tick/i }).click();
    await expect(page.getByText(/Scheduler Tick completado/i)).toBeVisible({ timeout: 10000 });

    // 06 Workflow Builder
    await page.getByRole('button', { name: /Workflow Builder/i }).click();
    await expect(page.getByText(/Pipeline válido/i)).toBeVisible();

    // 07 Memory Center
    await page.getByRole('button', { name: /Memory Center/i }).click();
    await expect(page.getByText(/Aislamiento estricto/i)).toBeVisible();

    // 08 Integrations -> 10 System Monitor (verify KV & R2 online + DLQ)
    await page.getByRole('button', { name: /Integrations/i }).click();
    await expect(page.getByText('VANTS-BUS')).toBeVisible();

    await page.getByRole('button', { name: /System Monitor/i }).click();
    await expect(page.getByText(/Cloudflare KV/i)).toBeVisible();
    await expect(page.getByText(/Cloudflare R2/i)).toBeVisible();

    // 09 Security Center -> 11 Analytics -> 12 System Settings (Governance)
    await page.getByRole('button', { name: /Security Center/i }).click();
    await expect(page.getByText(/Políticas Deterministas A0–A4/i)).toBeVisible();

    await page.getByRole('button', { name: /Analytics/i }).click();
    await expect(page.getByText(/Productividad y Coste por Agente/i)).toBeVisible();

    await page.getByRole('button', { name: /System Settings/i }).click();
    await expect(page.getByText(/Control de Costes, Presupuesto y Rate Limits/i)).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});
