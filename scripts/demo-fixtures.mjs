import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import sharp from "sharp";
import { move } from "../api/dist/store-service.js";
import { generateSku } from "../api/dist/catalog.js";

export async function seedDemo(db, env, directory) {
  const proof = await sharp(Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240"><rect width="640" height="240" fill="#f8f6ef"/><text x="32" y="82" font-size="34" font-family="sans-serif" fill="#00552e">EKRAF DEMO PAYMENT PROOF</text><text x="32" y="143" font-size="25" font-family="sans-serif" fill="#7f2520">SIMULATED - NO MONEY TRANSFERRED</text></svg>'
  )).png().toBuffer();
  writeFileSync(path.join(directory, "sample-proof.png"), proof);
  mkdirSync(env.MEDIA_STORAGE_DIR, { recursive: true });
  const keychainImage = "product-d17a0000-0000-4000-8000-000000000001.webp";
  const jacketImage = "product-d17a0000-0000-4000-8000-000000000002.webp";
  const qrisImage = "qris-d17a0000-0000-4000-8000-000000000003.png";
  await Promise.all([
    sharp("web/public/illustrations/hero-keychains.jpg").webp({ quality: 85 }).toFile(path.join(env.MEDIA_STORAGE_DIR, keychainImage)),
    sharp("web/public/illustrations/hero-faculty-jacket.png").webp({ quality: 85 }).toFile(path.join(env.MEDIA_STORAGE_DIR, jacketImage)),
    sharp("web/public/test-fixtures/non-payable-qris.svg").png().toFile(path.join(env.MEDIA_STORAGE_DIR, qrisImage)),
  ]);
  const passwordHash = await argon2.hash(env.E2E_PASSWORD);
  await db.$transaction(async tx => {
    async function user(email, name, phone, role) {
      return tx.user.upsert({ where: { email }, create: { email, name, phone, role, passwordHash }, update: {} });
    }
    const admin = await user(env.E2E_ADMIN_EMAIL, "Demo Admin", "080000000001", "ADMIN");
    const customer = await user(env.E2E_CUSTOMER_EMAIL, "Demo Customer", "080000000002", "CUSTOMER");
    async function product(id, details, variants) {
      const data = { status: "PUBLISHED", featured: false, ...details };
      await tx.product.upsert({ where: { id }, create: { id, ...data }, update: data });
      for (const [size, color, type, price, stock] of variants) {
        const options = { productId: id, size, color, type };
        const variant = await tx.productVariant.upsert({
          where: { productId_size_color_type: options },
          create: { ...options, sku: generateSku(), price },
          update: { price, active: true },
        });
        if (variant.onHand < stock) await move(tx, {
          variantId: variant.id, actorId: admin.id, type: "ADJUSTMENT",
          onHandDelta: stock - variant.onHand, reservedDelta: 0, reason: "Demo stock replenishment",
        });
      }
      return tx.productVariant.findMany({ where: { productId: id } });
    }
    const keys = await product("demo-keychain", {
      name: "EKRAF Acrylic Keychain", category: "Accessories", sellingType: "CONTINUOUS", featured: true,
      description: "Acrylic keychains featuring illustrated FMIPA department mascots. Choose your department.",
      imageKey: "/api/media/" + keychainImage, imageKeys: ["/api/media/" + keychainImage],
    }, ["PHYSICS", "COMPUTER SCIENCE", "CHEMISTRY"].map(type => ["STANDARD", "STANDARD", type, 7500, 50]));
    await product("demo-tote", {
      name: "Campus Tote Bag", category: "Tote Bag", sellingType: "CONTINUOUS",
      description: "A reusable campus tote for books and everyday essentials.",
    }, ["BLACK", "NATURAL"].map(color => ["STANDARD", color, "STANDARD", 55000, 20]));
    const jackets = await product("demo-jacket", {
      name: "Faculty Jacket", category: "Faculty Jacket", sellingType: "BATCH", embroideryRequired: true,
      description: "Made-to-order FMIPA faculty jacket in three sizes, with an embroidered name.",
      imageKey: "/api/media/" + jacketImage, imageKeys: ["/api/media/" + jacketImage],
    }, ["S", "M", "L"].map(size => [size, "STANDARD", "STANDARD", 265000, 0]));
    const now = Date.now();
    const window = { status: "OPEN", opensAt: new Date(now - 3600000), closesAt: new Date(now + 7 * 86400000) };
    const batch = await tx.batch.upsert({
      where: { id: "demo-jacket-batch" },
      create: { id: "demo-jacket-batch", productId: "demo-jacket", name: "Demo Faculty Jacket Batch", productionWeeks: 4, ...window },
      update: window,
    });
    const announcement = { title: "EKRAF Store presentation", body: "Demo orders are for campus pickup. Payments are simulated.", published: true };
    await tx.announcement.upsert({
      where: { id: "demo-announcement" }, create: { id: "demo-announcement", ...announcement }, update: announcement,
    });
    const instructions = "Simulated payment only. Upload sample-proof.png. Do not transfer money.";
    const bank = { type: "BANK_TRANSFER", name: "Demo Bank - Do not pay", bankName: "DEMO BANK", accountName: "DEMO ONLY", accountNumber: "0000000000", instructions, enabled: true };
    const qris = { type: "QRIS", name: "Demo QRIS - Not payable", qrImageKey: "/api/media/" + qrisImage, instructions, enabled: true };
    for (const [id, method] of [["demo-bank", bank], ["demo-qris", qris]]) {
      await tx.paymentMethod.upsert({ where: { id }, create: { id, ...method }, update: method });
    }
    const pending = await tx.paymentSubmission.findFirst({
      where: { paymentMethodId: "demo-bank", transactionReference: "DEMO-PRESENTATION", status: "SUBMITTED" },
    });
    if (pending) {
      const proofPath = path.join(env.RECEIPT_STORAGE_DIR, pending.proofKey);
      writeFileSync(proofPath, proof);
      return;
    }
    const key = keys.find(item => item.type === "PHYSICS");
    const jacket = jackets.find(item => item.size === "M");
    const order = await tx.order.create({
      data: {
        userId: customer.id, customerName: customer.name, customerPhone: customer.phone,
        paymentPlan: "BATCH_DEPOSIT", initialAmount: 140000, idempotencyKey: randomUUID(),
        expiresAt: new Date(now + 24 * 3600000),
        items: { create: [
          { variantId: key.id, itemDescription: "EKRAF Acrylic Keychain / Physics", unitPrice: key.price, quantity: 1 },
          { variantId: jacket.id, batchId: batch.id, itemDescription: "Faculty Jacket / M", embroideryName: "DEMO STUDENT", unitPrice: jacket.price, quantity: 1 },
        ] },
      },
      include: { items: true },
    });
    const item = order.items.find(line => !line.batchId);
    await move(tx, { variantId: key.id, orderId: order.id, orderItemId: item.id, type: "RESERVATION", onHandDelta: 0, reservedDelta: 1, reason: "Demo checkout reservation" });
    const proofKey = randomUUID() + ".png";
    writeFileSync(path.join(env.RECEIPT_STORAGE_DIR, proofKey), proof);
    await tx.paymentSubmission.create({ data: {
      orderId: order.id, paymentMethodId: "demo-bank", methodSnapshot: bank, amount: order.initialAmount,
      transactionReference: "DEMO-PRESENTATION", proofKey,
    } });
  }, { timeout: 15000 });
}
