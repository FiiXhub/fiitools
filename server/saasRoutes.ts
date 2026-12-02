import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import {
  OWNER_ADMIN_EMAIL,
  broadcastSaasEvent,
  getActiveSseCount,
  getClientIp,
  hashIpForAudit,
  registerSseClient,
  resolveSaasSession,
  unsealSaasSession,
  unregisterSseClient,
} from "./security.ts";
import {
  SAAS_PLANS,
  cancelInvoiceByActor,
  createCheckoutInvoice,
  getUserById,
  listAllInvoices,
  listAllUsers,
  listAuditLogs,
  listInvoicesForUser,
  markInvoicePaidByOwner,
  recordAuditLog,
  resetUserQuotaByOwner,
  toggleUserBanByOwner,
  updateUserPlanByOwner,
  type PlanId,
} from "./saasStore.ts";

async function requireActiveAuthenticatedUser(req: Request, res: Response) {
  const session = resolveSaasSession(req);
  if (!session) {
    res.status(401).json({ error: "Silakan login dengan Google, GitHub, atau Email terlebih dahulu." });
    return null;
  }
  const dbUser = await getUserById(session.userId);
  if (!dbUser || dbUser.is_banned) {
    res.status(403).json({ error: "Akun tidak aktif atau dinonaktifkan oleh Owner." });
    return null;
  }
  return { session, dbUser };
}

async function requireOwnerAdmin(req: Request, res: Response) {
  const session = resolveSaasSession(req);
  if (!session) {
    res.status(401).json({ error: "Autentikasi diperlukan untuk mengakses panel Owner." });
    return null;
  }
  const dbUser = await getUserById(session.userId);
  if (
    !dbUser ||
    dbUser.is_banned ||
    dbUser.role !== "owner" ||
    dbUser.email.toLowerCase() !== OWNER_ADMIN_EMAIL
  ) {
    await recordAuditLog({
      userId: session.userId,
      actorEmail: session.email,
      action: "admin.unauthorized_attempt",
      ipHash: hashIpForAudit(getClientIp(req)),
      userAgent: req.headers["user-agent"],
      severity: "critical",
      metadata: { path: req.originalUrl },
    });
    res.status(403).json({
      error: `Akses ditolak. Hanya Owner terverifikasi (${OWNER_ADMIN_EMAIL}) yang diizinkan.`,
    });
    return null;
  }
  return { session, dbUser };
}

export function registerSaasRoutes(
  app: Express,
  getBuildMetricsSnapshot: () => Promise<{
    totalBuilds: number;
    successBuilds: number;
    activeBuilds: number;
  }>
) {
  // 1. Public SaaS plans catalog & official Owner support contacts
  app.get("/api/saas/plans", (_req: Request, res: Response) => {
    res.json({
      plans: SAAS_PLANS,
      ownerContact: {
        email: "fiihostdev@gmail.com",
        whatsapp: "0895386427676",
        whatsappUrl: "https://wa.me/62895386427676",
        tiktok: "fiicruzh",
        tiktokUrl: "https://www.tiktok.com/@fiicruzh",
        instagram: "fiicruzh",
        instagramUrl: "https://www.instagram.com/fiicruzh",
      },
    });
  });

  // 2. Current user's invoices
  app.get("/api/saas/invoices", async (req: Request, res: Response) => {
    const active = await requireActiveAuthenticatedUser(req, res);
    if (!active) return;
    const invoices = await listInvoicesForUser(active.session.userId);
    res.json({ invoices });
  });

  // 3. Create SaaS Plan Upgrade Checkout Invoice (server-validated pricing only)
  app.post("/api/saas/checkout", async (req: Request, res: Response) => {
    const active = await requireActiveAuthenticatedUser(req, res);
    if (!active) return;
    const { dbUser } = active;

    const rawPlanId = typeof req.body?.planId === "string" ? req.body.planId.trim() : "";
    const paymentMethod =
      typeof req.body?.paymentMethod === "string"
        ? req.body.paymentMethod.trim()
        : "QRIS / Transfer Bank";

    if (rawPlanId !== "pro" && rawPlanId !== "enterprise") {
      res.status(400).json({ error: "Pilih paket Pro atau Studio Enterprise yang valid." });
      return;
    }

    try {
      const invoice = await createCheckoutInvoice({
        user: dbUser,
        planId: rawPlanId as PlanId,
        paymentMethod,
      });

      await recordAuditLog({
        userId: dbUser.id,
        actorEmail: dbUser.email,
        action: "saas.checkout.created",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "info",
        metadata: {
          planId: invoice.plan_id,
          amountIdr: invoice.amount_idr,
          ref: invoice.external_ref,
        },
      });

      broadcastSaasEvent("invoice:created", invoice, "owner");
      res.status(201).json({ invoice });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Gagal membuat invoice paket.",
      });
    }
  });

  // 4. Owner Command Center Overview (strictly fiihostdev@gmail.com)
  app.get("/api/admin/overview", async (req: Request, res: Response) => {
    const owner = await requireOwnerAdmin(req, res);
    if (!owner) return;

    const [users, invoices, auditLogs, buildStats] = await Promise.all([
      listAllUsers(),
      listAllInvoices(),
      listAuditLogs(),
      getBuildMetricsSnapshot(),
    ]);

    const paidRevenueIdr = invoices
      .filter((i) => i.status === "paid")
      .reduce((acc, i) => acc + i.amount_idr, 0);

    res.json({
      summary: {
        totalUsers: users.length,
        proUsers: users.filter((u) => u.plan_id !== "starter").length,
        pendingInvoices: invoices.filter((i) => i.status === "pending").length,
        paidRevenueIdr,
        totalBuilds: buildStats.totalBuilds,
        successBuilds: buildStats.successBuilds,
        activeBuilds: buildStats.activeBuilds,
        uptimeSeconds: Math.round(process.uptime()),
        activeRealtimeClients: getActiveSseCount(),
      },
      users,
      invoices,
      auditLogs,
    });
  });

  // 5. Owner Action: Change User Plan
  app.post("/api/admin/users/:id/plan", async (req: Request, res: Response) => {
    const owner = await requireOwnerAdmin(req, res);
    if (!owner) return;

    const targetId = req.params.id;
    const planId = typeof req.body?.planId === "string" ? req.body.planId.trim() : "";
    if (!["starter", "pro", "enterprise"].includes(planId)) {
      res.status(400).json({ error: "Plan ID tidak valid." });
      return;
    }

    const updated = await updateUserPlanByOwner(targetId, planId as PlanId);
    if (!updated) {
      res.status(404).json({ error: "Pengguna tidak ditemukan." });
      return;
    }

    await recordAuditLog({
      userId: owner.dbUser.id,
      actorEmail: owner.dbUser.email,
      action: "admin.user.plan_updated",
      ipHash: hashIpForAudit(getClientIp(req)),
      userAgent: req.headers["user-agent"],
      severity: "warn",
      metadata: { targetEmail: updated.email, planId: updated.plan_id },
    });

    broadcastSaasEvent(
      "user:updated",
      { userId: updated.id, planId: updated.plan_id },
      "all",
      updated.id
    );
    res.json({ user: updated });
  });

  // 6. Owner Action: Ban / Unban User
  app.post("/api/admin/users/:id/toggle-ban", async (req: Request, res: Response) => {
    const owner = await requireOwnerAdmin(req, res);
    if (!owner) return;

    const updated = await toggleUserBanByOwner(req.params.id);
    if (!updated) {
      res.status(400).json({ error: "Pengguna tidak ditemukan atau tidak boleh menonaktifkan Owner." });
      return;
    }

    await recordAuditLog({
      userId: owner.dbUser.id,
      actorEmail: owner.dbUser.email,
      action: updated.is_banned ? "admin.user.banned" : "admin.user.unbanned",
      ipHash: hashIpForAudit(getClientIp(req)),
      userAgent: req.headers["user-agent"],
      severity: "critical",
      metadata: { targetEmail: updated.email },
    });

    res.json({ user: updated });
  });

  // 7. Owner Action: Mark Invoice Paid & Instantly Activate Plan
  app.post("/api/admin/invoices/:id/mark-paid", async (req: Request, res: Response) => {
    const owner = await requireOwnerAdmin(req, res);
    if (!owner) return;

    const result = await markInvoicePaidByOwner(req.params.id);
    if (!result) {
      res.status(404).json({ error: "Invoice tidak ditemukan." });
      return;
    }

    await recordAuditLog({
      userId: owner.dbUser.id,
      actorEmail: owner.dbUser.email,
      action: "admin.invoice.marked_paid",
      ipHash: hashIpForAudit(getClientIp(req)),
      userAgent: req.headers["user-agent"],
      severity: "warn",
      metadata: {
        invoiceId: result.invoice.id,
        targetEmail: result.invoice.user_email,
        planId: result.invoice.plan_id,
        amountIdr: result.invoice.amount_idr,
      },
    });

    broadcastSaasEvent("invoice:paid", result.invoice, "all", result.invoice.user_id);
    res.json(result);
  });

  // 7b. Cancel user's own pending invoice
  app.post("/api/saas/invoices/:id/cancel", async (req: Request, res: Response) => {
    const active = await requireActiveAuthenticatedUser(req, res);
    if (!active) return;
    const { session } = active;

    try {
      const cancelled = await cancelInvoiceByActor({
        invoiceId: req.params.id,
        actorUserId: session.userId,
        isOwner: false,
      });
      if (!cancelled) {
        res.status(404).json({ error: "Invoice tidak ditemukan atau bukan milik akun Anda." });
        return;
      }

      await recordAuditLog({
        userId: session.userId,
        actorEmail: session.email,
        action: "saas.invoice.cancelled",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "info",
        metadata: { invoiceId: cancelled.id, ref: cancelled.external_ref },
      });

      res.json({ invoice: cancelled });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Gagal membatalkan invoice.",
      });
    }
  });

  // 7c. Owner Action: Cancel/expire pending invoice
  app.post("/api/admin/invoices/:id/cancel", async (req: Request, res: Response) => {
    const owner = await requireOwnerAdmin(req, res);
    if (!owner) return;

    try {
      const cancelled = await cancelInvoiceByActor({
        invoiceId: req.params.id,
        actorUserId: owner.dbUser.id,
        isOwner: true,
      });
      if (!cancelled) {
        res.status(404).json({ error: "Invoice tidak ditemukan." });
        return;
      }

      await recordAuditLog({
        userId: owner.dbUser.id,
        actorEmail: owner.dbUser.email,
        action: "admin.invoice.cancelled",
        ipHash: hashIpForAudit(getClientIp(req)),
        userAgent: req.headers["user-agent"],
        severity: "warn",
        metadata: { invoiceId: cancelled.id, targetEmail: cancelled.user_email },
      });

      res.json({ invoice: cancelled });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Gagal membatalkan invoice.",
      });
    }
  });

  // 7d. Owner Action: Reset monthly build quota for a user
  app.post("/api/admin/users/:id/reset-quota", async (req: Request, res: Response) => {
    const owner = await requireOwnerAdmin(req, res);
    if (!owner) return;

    const updated = await resetUserQuotaByOwner(req.params.id);
    if (!updated) {
      res.status(404).json({ error: "Pengguna tidak ditemukan." });
      return;
    }

    await recordAuditLog({
      userId: owner.dbUser.id,
      actorEmail: owner.dbUser.email,
      action: "admin.user.quota_reset",
      ipHash: hashIpForAudit(getClientIp(req)),
      userAgent: req.headers["user-agent"],
      severity: "warn",
      metadata: { targetEmail: updated.email },
    });

    broadcastSaasEvent(
      "user:updated",
      { userId: updated.id, monthlyBuildsUsed: 0 },
      "all",
      updated.id
    );
    res.json({ user: updated });
  });

  // 8. Real-time Server-Sent Events (SSE) stream for authenticated tenant build & SaaS telemetry updates
  app.get("/api/events", async (req: Request, res: Response) => {
    const queryToken = typeof req.query.token === "string" ? req.query.token.trim() : "";
    const session = resolveSaasSession(req) || (queryToken ? unsealSaasSession(queryToken) : null);
    if (!session) {
      res.status(401).json({ error: "Autentikasi diperlukan untuk stream real-time." });
      return;
    }
    const dbUser = await getUserById(session.userId);
    if (!dbUser || dbUser.is_banned) {
      res.status(403).json({ error: "Akun tidak aktif atau dinonaktifkan oleh Owner." });
      return;
    }

    const clientId = crypto.randomUUID();

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    registerSseClient({
      id: clientId,
      res,
      userId: session.userId,
      userEmail: session.email,
      role: session.role,
    });

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      })}\n\n`
    );

    const keepAlive = setInterval(() => {
      try {
        res.write(`: heartbeat\n\n`);
      } catch {
        clearInterval(keepAlive);
        unregisterSseClient(clientId);
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(keepAlive);
      unregisterSseClient(clientId);
    });
  });

  // 9. Public uptime & real-time health endpoint
  app.get("/api/health", async (_req: Request, res: Response) => {
    const stats = await getBuildMetricsSnapshot();
    res.json({
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      sseConnections: getActiveSseCount(),
      builds: stats,
    });
  });
}
