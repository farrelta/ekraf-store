import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, closeSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import net from "node:net";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../api/dist/generated/prisma/client.js";
import { move } from "../api/dist/store-service.js";
import { generateSku } from "../api/dist/catalog.js";
import argon2 from "argon2";
import concurrently from "concurrently";
import { seedDemo } from "./demo-fixtures.mjs";

const script = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(script), "..");
process.chdir(root);
const demo = process.argv.includes("--demo");
const profile = demo ? "demo" : "e2e";
const directory = path.join(root, "api/storage", profile);
const envFile = path.join(root, ".env." + profile);
const pidFile = path.join(directory, "server.json");
const databaseName = demo ? "ekraf_presentation_demo_test" : "ekraf_manual_e2e_test";
const webPort = demo ? 5188 : 5187;
const apiPort = demo ? 3920 : 3919;
const origin = "http://127.0.0.1:" + webPort;
const apiOrigin = "http://127.0.0.1:" + apiPort;
const cookieName = "ekraf." + profile + ".sid";
const privatePath = demo ? "ekraf-demo-admin-panel" : "ekraf-test-admin-panel";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0WQAAAAASUVORK5CYII=", "base64");
function environment() {
  if (!existsSync(envFile)) throw new Error("Run npm run " + profile + ":prepare first.");
  const env = parseEnv(readFileSync(envFile, "utf8"));
  const url = new URL(env.DATABASE_URL);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/" + databaseName)
    throw new Error("Refusing to use a database outside the dedicated local test environment.");
  const isolated = { ...process.env, ...env };
  for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_MEDIA_BUCKET", "R2_RECEIPTS_BUCKET", "R2_MEDIA_ORIGIN"]) isolated[key] = "";
  if (demo && (env.FRONTEND_ORIGIN !== origin || env.API_INTERNAL_ORIGIN !== apiOrigin ||
    url.hostname !== "127.0.0.1" || url.port !== "55438" ||
    env.API_PORT !== String(apiPort) || env.API_HOST !== "127.0.0.1" ||
    env.SESSION_COOKIE_NAME !== cookieName || env.NEXT_DIST_DIR !== ".next-demo" ||
    path.resolve(env.RECEIPT_STORAGE_DIR ?? "") !== path.join(directory, "receipts") ||
    path.resolve(env.MEDIA_STORAGE_DIR ?? "") !== path.join(directory, "media"))) {
    throw new Error("Demo settings must use the dedicated loopback ports and storage paths.");
  }
  return { ...isolated, NEXT_PUBLIC_E2E_MODE: "true", MEDIA_STORAGE_DIR: env.MEDIA_STORAGE_DIR ?? path.join(directory, "media"), NODE_ENV: "development" };
}
function connection(databaseUrl) {
  const pool = new Pool({ connectionString: databaseUrl });
  return { pool, db: new PrismaClient({ adapter: new PrismaPg(pool) }) };
}
function addresses(env) {
  console.log(`Customer: ${origin}`);
  console.log(`Admin: ${origin}/${env.ADMIN_PANEL_PATH}`);
  console.log(`Admin login: ${env.E2E_ADMIN_EMAIL}`);
  console.log(`Customer login: ${env.E2E_CUSTOMER_EMAIL}`);
  if (!demo) console.log(`Other customer: customer2@example.test; legacy account: legacy@example.test`);
  if (!demo || process.argv[2] === "info") console.log(`Test-only password for these accounts: ${env.E2E_PASSWORD}`);
  else console.log("Run npm run demo:info for the generated demo password.");
  console.log("Payments are simulated. Never send real money. See docs/E2E-TESTING.md.");
}
async function demoDatabase() {
  const container = "ekraf-presentation-db";
  const bootstrapFile = path.join(directory, "postgres.env");
  const names = execFileSync("docker", ["ps", "-a", "--filter", "name=^/" + container + "$", "--format", "{{.Names}}"], { encoding: "utf8" }).trim();
  if (names && !existsSync(bootstrapFile)) throw new Error("Demo PostgreSQL exists without its credentials; refusing to adopt it.");
  if (!existsSync(bootstrapFile)) writeFileSync(bootstrapFile, "POSTGRES_PASSWORD=" + randomBytes(24).toString("hex") + "\n", { mode: 0o600 });
  const { POSTGRES_PASSWORD: password } = parseEnv(readFileSync(bootstrapFile, "utf8"));
  if (!names) {
    await freePort(55438);
    execFileSync("docker", ["run", "-d", "--name", container, "--label", "org.ekraf.environment=demo", "--publish", "127.0.0.1:55438:5432", "--env-file", bootstrapFile, "postgres:17-alpine"], { stdio: "ignore" });
  } else {
    const label = execFileSync("docker", ["inspect", "--format", '{{index .Config.Labels "org.ekraf.environment"}}', container], { encoding: "utf8" }).trim();
    if (label !== "demo") throw new Error("Refusing to start a container that is not tagged as the demo.");
    execFileSync("docker", ["start", container], { stdio: "ignore" });
  }
  const url = new URL("postgresql://postgres@127.0.0.1:55438/postgres?schema=public");
  url.password = password;
  const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 1000 });
  try {
    for (let attempt = 0; attempt < 45; attempt++) {
      try { await pool.query("SELECT 1"); return url; } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("Demo PostgreSQL did not become ready. Check docker logs " + container);
  } finally { await pool.end(); }
}
async function prepare(build = true) {
  if (demo && build && existsSync(pidFile) && alive(JSON.parse(readFileSync(pidFile, "utf8")).pid)) {
    throw new Error("Stop the demo before rebuilding it. Use npm run demo:reset to refresh fixtures while it runs.");
  }
  mkdirSync(directory, { recursive: true });
  const target = demo ? await demoDatabase() : new URL(parseEnv(readFileSync(path.join(root, ".env"), "utf8")).DATABASE_URL);
  if (!["localhost", "127.0.0.1"].includes(target.hostname) || target.pathname === "/" + databaseName)
    throw new Error("The normal database must be a different local database.");
  const adminPool = new Pool({ connectionString: target.href });
  try {
    const result = await adminPool.query("SELECT 1 FROM pg_database WHERE datname=$1", [databaseName]);
    if (result.rowCount && !existsSync(envFile)) throw new Error("Test database already exists without its environment file; refusing to adopt it.");
    if (!result.rowCount) await adminPool.query("CREATE DATABASE " + databaseName);
  } finally { await adminPool.end(); }
  if (!existsSync(envFile)) {
    target.pathname = "/" + databaseName;
    const env = {
      DATABASE_URL: target.toString(), SESSION_SECRET: randomBytes(32).toString("hex"), SESSION_COOKIE_NAME: cookieName,
      API_HOST: "127.0.0.1", API_PORT: String(apiPort), FRONTEND_ORIGIN: origin, API_INTERNAL_ORIGIN: apiOrigin,
      ADMIN_PANEL_PATH: privatePath, RECEIPT_STORAGE_DIR: path.join(directory, "receipts").replaceAll("\\", "/"),
      MEDIA_STORAGE_DIR: path.join(directory, "media").replaceAll("\\", "/"),
      NEXT_DIST_DIR: ".next-" + profile, NEXT_PUBLIC_E2E_MODE: "true", ALLOWED_DEV_ORIGINS: "127.0.0.1",
      ALLOW_ADMIN_BOOTSTRAP: "false", ADMIN_BOOTSTRAP_TOKEN: "", NODE_ENV: "development",
      E2E_ADMIN_EMAIL: demo ? "admin@demo.example.test" : "admin@example.test", E2E_CUSTOMER_EMAIL: demo ? "customer@demo.example.test" : "customer@example.test", E2E_PASSWORD: "Test-"+randomBytes(12).toString("hex")+"!9aA",
    };
    writeFileSync(envFile, Object.entries(env).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join("\n")+"\n", { mode: 0o600 });
  }
  const env = environment();
  execFileSync(process.execPath, [path.join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"], { cwd: path.join(root,"api"), env, stdio: "inherit" });
  mkdirSync(env.RECEIPT_STORAGE_DIR, { recursive: true });
  writeFileSync(path.join(directory, "sample-proof.png"), png);
  const assets = path.join(root, "web/public/test-fixtures");
  mkdirSync(assets, { recursive: true });
  writeFileSync(path.join(assets, "non-payable-qris.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><rect width="400" height="400" fill="white"/><rect x="12" y="12" width="376" height="376" fill="none" stroke="#00552e" stroke-width="4"/><text x="200" y="160" text-anchor="middle" font-family="sans-serif" font-size="32" fill="#00552e">TEST QRIS</text><text x="200" y="215" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#a02020">NOT PAYABLE</text><text x="200" y="265" text-anchor="middle" font-family="sans-serif" font-size="16">Use the sample proof without paying</text></svg>');
  const { pool, db } = connection(env.DATABASE_URL);
  try {
    if (demo) {
      await seedDemo(db, env, directory);
      console.log("Demo catalog, accounts, payment settings and pending proof are ready.");
    } else if (await db.user.count()) {
      console.log("Existing test data retained; prepare never resets your test orders.");
    } else {
      const passwordHash = await argon2.hash(env.E2E_PASSWORD, { type: argon2.argon2id });
      await db.$transaction(async tx => {
        const admin = await tx.user.create({ data: { name:"TEST Admin", email:env.E2E_ADMIN_EMAIL, phone:"080000000001", role:"ADMIN", passwordHash } });
        const customer = await tx.user.create({ data: { name:"TEST Customer", email:env.E2E_CUSTOMER_EMAIL, phone:"080000000002", passwordHash } });
        await tx.user.create({ data: { name:"TEST Other Customer", email:"customer2@example.test", phone:"080000000003", passwordHash } });
        await tx.user.create({ data: { name:"TEST Legacy Customer", email:"legacy@example.test", passwordHash } });
        async function product(name, category, sellingType, variants, status="PUBLISHED") {
          const p = await tx.product.create({ data:{ name,category,sellingType,status,description:"TEST DATA — for local full-flow checks only.",featured:true } });
          const result=[];
          for (const input of variants) {
            const { stock=0,...options }=input;
            const v=await tx.productVariant.create({data:{productId:p.id,sku:generateSku(),size:"STANDARD",color:"STANDARD",type:"STANDARD",...options}});
            if(stock)await move(tx,{variantId:v.id,actorId:admin.id,type:"ADJUSTMENT",onHandDelta:stock,reservedDelta:0,reason:"TEST initial stock"});
            result.push(v);
          }
          return { ...p, variants: result };
        }
        await product("TEST Everyday Tee","T-shirt","CONTINUOUS",[
          {size:"M",color:"BLACK",price:"85000",stock:10},{size:"L",color:"BLACK",price:"85000",stock:8},{size:"M",color:"WHITE",price:"85000",stock:5},
        ]);
        const keychain=await product("TEST Department Keychain","Accessories","CONTINUOUS",[
          {type:"PHYSICS",price:"12001.01",stock:5},{type:"COMPUTER SCIENCE",price:"12001.01",stock:3},{type:"CHEMISTRY",price:"12001.01",stock:0},
        ]);
        await product("TEST Tote Bag","Tote Bag","CONTINUOUS",[{color:"BLACK",price:"55000",stock:3},{color:"WHITE",price:"55000",stock:2}]);
        await product("TEST Sticker","Accessories","CONTINUOUS",[{price:"10000",stock:10}]);
        const jacket=await product("TEST Faculty Jacket","Faculty Jacket","BATCH",[{size:"S",price:"265000"},{size:"M",price:"265000"},{size:"L",price:"275000"}]);
        await product("TEST Unused Draft","Accessories","CONTINUOUS",[{price:"10000"}],"DRAFT");
        const now=Date.now(),day=86400000;
        await tx.batch.create({data:{productId:jacket.id,name:"TEST Open Batch",status:"OPEN",opensAt:new Date(now-3600000),closesAt:new Date(now+7*day),productionWeeks:4,announcement:"TEST batch open — simulated checkout, no real payment."}});
        await tx.batch.create({data:{productId:jacket.id,name:"TEST Next Batch",status:"DRAFT",opensAt:new Date(now+day),closesAt:new Date(now+14*day),productionWeeks:4}});
        await tx.batch.create({data:{productId:jacket.id,name:"TEST Expired Window",status:"OPEN",opensAt:new Date(now-7*day),closesAt:new Date(now-day),productionWeeks:4}});
        await tx.paymentMethod.create({data:{name:"TEST Bank — DO NOT PAY",type:"BANK_TRANSFER",bankName:"TEST BANK",accountName:"TEST ONLY — NO TRANSFER",accountNumber:"0000000000",instructions:"Simulated payment only. Do not transfer money. Upload api/storage/e2e/sample-proof.png, then verify it in the test admin panel."}});
        await tx.paymentMethod.create({data:{name:"TEST QRIS — NOT PAYABLE",type:"QRIS",qrImageKey:"/test-fixtures/non-payable-qris.svg",instructions:"This is not a payment QR. Upload the sample proof without sending money."}});
        const v=keychain.variants[0];
        const overdue=await tx.order.create({data:{userId:customer.id,customerName:customer.name,customerPhone:customer.phone,initialAmount:v.price,idempotencyKey:randomUUID(),createdAt:new Date(now-25*3600000),expiresAt:new Date(now-3600000),items:{create:{variantId:v.id,itemDescription:"TEST overdue keychain — expiry worker fixture",unitPrice:v.price,quantity:1}}},include:{items:true}});
        await move(tx,{variantId:v.id,orderId:overdue.id,orderItemId:overdue.items[0].id,type:"RESERVATION",onHandDelta:0,reservedDelta:1,reason:"TEST overdue reservation — released by expiry worker"});
      }, { timeout:15000 });
      console.log("Seeded 4 accounts, 6 products, 3 batches, 2 non-payable methods, and 1 overdue-order fixture.");
    }
  } finally { await db.$disconnect(); await pool.end(); }
  if (demo && build) execFileSync(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "build"], { cwd: path.join(root, "web"), env: { ...env, NODE_ENV: "production" }, stdio: "inherit" });
  addresses(env);
}
async function check() {
  const env = environment();
  const health = await fetch(origin+"/api/health");
  if (!health.ok) throw new Error("Test API/database health check failed.");
  const html = await (await fetch(origin)).text();
  if (!html.includes("TEST STORE")) throw new Error("Test banner is missing; check the test frontend configuration.");
  async function login(endpoint, email) {
    const csrfResponse = await fetch(origin+"/api/csrf");
    const initialCookie = csrfResponse.headers.getSetCookie().map(value=>value.split(";")[0]).join("; ");
    if (!initialCookie.startsWith(cookieName + "=")) throw new Error("Test session cookie isolation failed.");
    const { token } = await csrfResponse.json();
    const response = await fetch(origin+endpoint, { method:"POST", headers:{"Content-Type":"application/json",Origin:origin,Cookie:initialCookie,"X-CSRF-Token":token},body:JSON.stringify({email,password:env.E2E_PASSWORD}) });
    if (!response.ok) throw new Error("Test account sign-in failed for "+email);
    return response.headers.getSetCookie().map(value=>value.split(";")[0]).join("; ");
  }
  const admin = await login("/api/admin/login",env.E2E_ADMIN_EMAIL);
  const customer = await login("/api/auth/login",env.E2E_CUSTOMER_EMAIL);
  const catalog = await fetch(origin+"/api/admin/products",{headers:{Cookie:admin}});
  if (!catalog.ok) throw new Error("Admin cannot access the test catalog.");
  if ((await fetch(origin+"/api/admin/products",{headers:{Cookie:customer}})).status!==403) throw new Error("Customer admin-isolation check failed.");
  const proof=path.join(directory,"sample-proof.png");
  if(!existsSync(proof))throw new Error("Sample proof is missing.");
  console.log("Ready: test banner, isolated cookie, database, admin/customer sign-in, catalog, and customer access restrictions verified.");
}
async function freePort(port) {
  await new Promise((resolve,reject)=>{const server=net.createServer();server.once("error",()=>reject(new Error(`Port ${port} is already in use; existing processes were left untouched.`)));server.listen(port,"127.0.0.1",()=>server.close(resolve));});
}
function alive(pid) { try{process.kill(pid,0);return true;}catch{return false;} }
async function dev() {
  const env=environment();
  await Promise.all([freePort(apiPort),freePort(webPort)]);
  const { result }=concurrently([
    {name:"test-api",command:demo ? "node dist/index.js" : "node ../node_modules/tsx/dist/cli.mjs watch src/index.ts",cwd:path.join(root,"api"),env},
    {name:"test-web",command:"node ../node_modules/next/dist/bin/next " + (demo ? "start" : "dev") + " --hostname 127.0.0.1 --port " + webPort,cwd:path.join(root,"web"),env:demo ? {...env, NODE_ENV:"production"} : env},
  ],{killOthersOn:["failure","success"],prefix:"name"});
  addresses(env);await result;
}
async function start() {
  const env=environment();
  if(existsSync(pidFile)){const state=JSON.parse(readFileSync(pidFile,"utf8"));if(alive(state.pid)){console.log("Test environment already running.");addresses(env);return;}}
  await Promise.all([freePort(apiPort),freePort(webPort)]);
  if (demo) await demoDatabase();
  const log=openSync(path.join(directory,"server.log"),"a");
  const child=spawn(process.execPath,[script,"dev", ...(demo ? ["--demo"] : [])],{cwd:root,detached:true,windowsHide:true,stdio:["ignore",log,log]});
  child.unref();closeSync(log);writeFileSync(pidFile,JSON.stringify({pid:child.pid,script}));
  for(let attempt=0;attempt<90;attempt++){
    if(!alive(child.pid))throw new Error("Test server stopped. See " + path.join(directory, "server.log"));
    try{const [api,web]=await Promise.all([fetch(apiOrigin + "/api/health",{signal:AbortSignal.timeout(2000)}),fetch(origin,{signal:AbortSignal.timeout(5000)})]);if(api.ok&&web.ok){addresses(env);return;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  throw new Error("Startup timed out. See " + path.join(directory, "server.log") + " and run npm run " + profile + ":stop to stop this profile.");
}
function stop() {
  if(!existsSync(pidFile)){console.log("No managed test environment is running.");return;}
  const {pid}=JSON.parse(readFileSync(pidFile,"utf8"));
  if(alive(pid)){
    const command=process.platform==="win32" ? execFileSync("powershell.exe",["-NoProfile","-Command",`(Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}').CommandLine`],{encoding:"utf8"}) : execFileSync("ps",["-p",String(pid),"-o","args="],{encoding:"utf8"});
    if(!command.toLowerCase().includes(script.toLowerCase())||!command.includes("dev")||command.includes("--demo")!==demo)throw new Error("Recorded PID belongs to another process; refusing to stop it.");
    if(process.platform==="win32")execFileSync("taskkill",["/PID",String(pid),"/T","/F"],{stdio:"pipe"});else process.kill(-pid,"SIGTERM");
  }
  unlinkSync(pidFile);console.log("Test servers stopped. Test data retained.");
}
try {
  switch(process.argv[2]){
    case "prepare": await prepare();break;
    case "reset":
      if (!demo || !existsSync(envFile)) throw new Error("Prepare the demo before resetting its fixtures.");
      await prepare(false);
      break;
    case "start": await start();break;
    case "dev": await dev();break;
    case "stop": stop();break;
    case "info": addresses(environment());break;
    case "check": await check();break;
    default: throw new Error("Use prepare, start, dev, stop, info, or check.");
  }
} catch(error) { console.error(error instanceof Error ? error.message : "Test environment failed.");process.exitCode=1; }
