import { useMemo, useState } from "react";
import {
  ArrowDown,
  Check,
  ChevronDown,
  ExternalLink,
  Home,
  Landmark,
  Lightbulb,
  PiggyBank,
  ShieldCheck,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { Card, Chip, Empty, SectionTitle, Stat } from "./ui";
import { fmtMoney, ymLabel } from "../lib/format";
import { today } from "../lib/model";
import { cn } from "../lib/utils";
import { buildSchedule, debtPriority, debtsAt, payoffMonth, summarize, ymAdd } from "../money/model";
import { START_MONTH } from "../money/constants";

// ---------------------------------------------------------------------------
// Money plan as a step-by-step flow, like a study summary: where the money
// comes from, where it must go, what is left, and how to split what is left.
// Numbers are read live from Kasidit Money (read-only); purchase amounts come
// from this app's own plans ("ซื้อของ" plans with "≈$1,234" in the title).
// ---------------------------------------------------------------------------

const SAVE_SHARE = 0.5; // rule: at least half of what is left goes to savings
const EMERGENCY_MONTHS = 3;

const SEG = {
  fixed: { label: "ค่าใช้จ่ายประจำ", color: "var(--color-dim)" },
  debt: { label: "ผ่อนหนี้", color: "var(--color-bad)" },
  buy: { label: "ซื้อของตามแผน", color: "var(--color-warn)" },
  save: { label: "เก็บ", color: "var(--color-good)" },
};

function planBuys(plans) {
  const out = {};
  for (const p of plans || []) {
    if (p.cat !== "ซื้อของ" || p.status === "skip" || !p.date) continue;
    const m = String(p.title || "").match(/≈\s*\$\s*([\d,]+)/);
    if (!m) continue;
    const ym = p.date.slice(0, 7);
    const amt = Number(m[1].replace(/,/g, "")) || 0;
    (out[ym] = out[ym] || { total: 0, list: [] }).total += amt;
    out[ym].list.push({ title: p.title, note: p.note, amt, done: p.status === "done" });
  }
  return out;
}

function Bar({ parts, total }) {
  return (
    <div className="flex h-3 w-full overflow-hidden rounded-full bg-inner" role="img" aria-label="สัดส่วนรายรับ">
      {parts.map(([k, v]) =>
        v > 0 ? <div key={k} style={{ width: `${Math.max(0, (v / total) * 100)}%`, background: SEG[k].color }} title={`${SEG[k].label} ${fmtMoney(v)}`} /> : null
      )}
    </div>
  );
}

function Node({ n, icon: Icon, title, amount, tone, sub, open, onToggle, children }) {
  return (
    <div>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full text-left">
        <Card className={cn("flex items-center gap-3 p-3 transition hover:border-line-strong", open && "border-accent/40")}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-inner text-sm font-bold" style={{ color: tone }}>
            {n}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-semibold">
              <Icon className="h-4 w-4 text-dim" aria-hidden="true" /> {title}
            </div>
            {sub ? <div className="mt-0.5 truncate text-xs text-dim">{sub}</div> : null}
          </div>
          <div className="num shrink-0 text-right text-base font-bold" style={{ color: tone }}>
            {amount}
          </div>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-dim transition", open && "rotate-180")} aria-hidden="true" />
        </Card>
      </button>
      {open ? <div className="mx-2 rounded-b-xl border border-t-0 border-line bg-inner/60 px-3 py-2.5 text-sm">{children}</div> : null}
    </div>
  );
}

function Arrow({ label }) {
  return (
    <div className="flex items-center gap-2 py-1 pl-5 text-xs text-faint">
      <ArrowDown className="h-4 w-4" aria-hidden="true" /> {label}
    </div>
  );
}

function Row({ name, value, dim }) {
  return (
    <div className={cn("flex justify-between gap-3 py-0.5", dim && "text-dim")}>
      <span className="min-w-0 truncate">{name}</span>
      <span className="num shrink-0">{value}</span>
    </div>
  );
}

export default function FinanceTab({ mx, money }) {
  const st = money.state;
  const cur = today().slice(0, 7) < START_MONTH ? START_MONTH : today().slice(0, 7);
  const [sel, setSel] = useState(cur);
  const [open, setOpen] = useState("left");
  const [rule, setRule] = useState(null);

  const buys = useMemo(() => planBuys(mx.state.plans), [mx.state.plans]);

  const data = useMemo(() => {
    if (!st) return null;
    const until = ymAdd(cur, 11);
    const sched = buildSchedule(st, until);
    let cum = 0;
    let pool = 0; // unused buy allowance carried from earlier months
    const rows = sched
      .filter((m) => m.ym >= cur)
      .map((m) => {
        const s = summarize(m, st);
        const fixed = s.rent + s.other;
        const left = s.remaining;
        const buy = buys[m.ym]?.total || 0;
        const save = left - buy + s.savings; // savings already planned in Money are savings too
        cum += save;
        const budget = pool + Math.max(0, left) * (1 - SAVE_SHARE);
        pool = Math.max(0, budget - buy);
        return { m, s, fixed, left, buy, save, cum, budget };
      });
    const debts = debtPriority(debtsAt(st.debts, rows[0].m)).map((d) => ({ ...d, payoff: payoffMonth(sched, d.id) }));
    const allDebts = st.debts.map((d) => ({ ...d, payoff: payoffMonth(sched, d.id) }));
    return { rows, debts, allDebts };
  }, [st, cur, buys]);

  if (money.status === "loading" || (money.status === "idle" && !st)) return <Empty>กำลังโหลดข้อมูลจาก Money…</Empty>;
  if (!data) {
    return (
      <Empty>
        ยังอ่านข้อมูลจาก money.kasion.dev ไม่ได้ ({money.status}) ·{" "}
        <a className="text-accent underline" href="https://money.kasion.dev">
          เปิด Money
        </a>
      </Empty>
    );
  }

  const row = data.rows.find((r) => r.m.ym === sel) || data.rows[0];
  const { s, m } = row;
  const rate = s.rate;
  const thb = (mxn) => fmtMoney(mxn / rate, "THB");
  const emergencyTarget = (data.rows[0].fixed + data.rows[0].s.debtMXN) * EMERGENCY_MONTHS;
  const reachIdx = data.rows.findIndex((r) => r.cum >= emergencyTarget);
  const overBuy = row.buy > row.budget + 1;
  const maxCum = Math.max(1, ...data.rows.map((r) => Math.abs(r.cum)));
  const debtName = Object.fromEntries(st.debts.map((d) => [d.id, d.name]));
  const endingThisMonth = data.allDebts.filter((d) => d.payoff === m.ym);

  const checks = mx.state.financeChecks?.[m.ym] || [];
  const toggle = (id) =>
    mx.setState((x) => {
      const prev = x.financeChecks?.[m.ym] || [];
      const next = prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id];
      return { ...x, financeChecks: { ...(x.financeChecks || {}), [m.ym]: next } };
    });

  const todo = [
    { id: "save", text: `เงินเข้าแล้ว แบ่งเก็บก่อนใช้ ${fmtMoney(Math.max(0, row.save))}`, show: row.save > 0 },
    { id: "rent", text: `จ่ายค่าที่พักรวม ${fmtMoney(s.rent)} (ค่าเช่าจ่ายวันที่ 25 + ขอใบเสร็จ)`, show: s.rent > 0 },
    { id: "transfer", text: `โอนไปไทย ${fmtMoney(s.transferTHB, "THB")} สำหรับผ่อนหนี้`, show: s.transferTHB > 0 },
    { id: "debt", text: `จ่ายหนี้ครบ ${Object.values(m.debts).filter((v) => v > 0).length} ก้อน รวม ${fmtMoney(s.debtTHB, "THB")}`, show: s.debtTHB > 0 },
    { id: "buy", text: `ซื้อของตามแผนด้วยเงินสด ไม่เกิน ${fmtMoney(row.buy)}`, show: row.buy > 0 },
    { id: "log", text: "บันทึกรายจ่ายจริงใน Money", show: true },
  ].filter((t) => t.show);

  const RULES = [
    {
      t: "จ่ายตัวเองก่อน",
      icon: PiggyBank,
      why: "ถ้าใช้ก่อนแล้วค่อยเก็บ ส่วนใหญ่จะไม่เหลือให้เก็บ",
      now: `วันเงินเข้า ย้าย ${fmtMoney(Math.max(0, row.left) * SAVE_SHARE)} (ครึ่งหนึ่งของเงินเหลือ) ไปบัญชีเก็บทันที`,
    },
    {
      t: "ซื้อของด้วยเงินสด ไม่ใช้บัตรเครดิต",
      icon: ShoppingBag,
      why: "ผ่อนผ่านบัตรมีดอกเบี้ย ของที่ผ่อนจะแพงกว่าราคาจริง และเพิ่มหนี้ก้อนใหม่",
      now: row.buy > 0 ? `เดือนนี้ซื้อตามแผน ${fmtMoney(row.buy)} · งบซื้อสะสม ${fmtMoney(row.budget)}` : `เดือนนี้ไม่ซื้อ · งบซื้อสะสมไว้ ${fmtMoney(row.budget)} สำหรับเดือนถัดไป`,
    },
    {
      t: "ของชิ้นใหญ่ซื้อเดือนโบนัส",
      icon: Wallet,
      why: "เดือนที่มีโบนัสเงินเหลือมากกว่าปกติหลายเท่า ซื้อแล้วยังเก็บได้",
      now: `เดือนเงินเหลือมาก: ${data.rows
        .filter((r) => r.left > data.rows[0].left * 2)
        .map((r) => ymLabel(r.m.ym))
        .join(", ") || "–"}`,
    },
    {
      t: "โปะหนี้ดอกสูงก่อน",
      icon: Landmark,
      why: "ก้อนที่ดอกสูงสุดกินเงินมากที่สุด ปิดก้อนนี้ได้ = ได้ผลตอบแทนเท่ากับดอกเบี้ยแบบไม่มีความเสี่ยง",
      now: data.debts.length ? `ก้อนแรกที่ควรโปะ: ${data.debts[0].name} (ดอก ${data.debts[0].apr ?? "?"}%)` : "ไม่มีหนี้",
    },
    {
      t: `เงินฉุกเฉิน ${EMERGENCY_MONTHS} เดือน`,
      icon: ShieldCheck,
      why: "ถ้าตกงานหรือป่วย ยังจ่ายค่าเช่าและหนี้ได้ 3 เดือนโดยไม่ต้องกู้เพิ่ม",
      now: `เป้า ${fmtMoney(emergencyTarget)} · ${reachIdx >= 0 ? "ถึงเป้าประมาณ " + ymLabel(data.rows[reachIdx].m.ym) : "ยังไม่ถึงใน 12 เดือน"}`,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Month picker = timeline of cumulative savings */}
      <Card className="p-3">
        <SectionTitle
          right={
            <a href="https://money.kasion.dev" className="inline-flex items-center gap-1 hover:text-ink">
              ข้อมูลจาก Money <ExternalLink className="h-3 w-3" />
            </a>
          }
        >
          เส้นทางเงิน 12 เดือน
        </SectionTitle>
        <div className="flex h-28 items-end gap-1" role="tablist" aria-label="เลือกเดือน">
          {data.rows.map((r) => {
            const h = Math.max(4, (Math.abs(r.cum) / maxCum) * 88);
            const debtEnds = data.allDebts.some((d) => d.payoff === r.m.ym);
            return (
              <button
                key={r.m.ym}
                type="button"
                role="tab"
                aria-selected={r.m.ym === sel}
                onClick={() => setSel(r.m.ym)}
                className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1"
                title={`${ymLabel(r.m.ym)} · เก็บสะสม ${fmtMoney(r.cum)}`}
              >
                <span className="h-3 text-[10px] leading-none">{r.buy > 0 ? "🛍" : debtEnds ? "🎉" : ""}</span>
                <span
                  className={cn("w-full rounded-t-md transition", r.m.ym === sel ? "opacity-100" : "opacity-50 group-hover:opacity-80")}
                  style={{ height: h, background: r.cum >= 0 ? "var(--color-good)" : "var(--color-bad)" }}
                />
                <span className={cn("text-[10px] leading-none", r.m.ym === sel ? "font-bold text-ink" : "text-faint")}>{ymLabel(r.m.ym).split(" ")[0]}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-dim">
          <span>แท่ง = เงินเก็บสะสม</span>
          <span>🛍 = เดือนที่มีแผนซื้อ</span>
          <span>🎉 = หนี้ก้อนหนึ่งหมด</span>
        </div>
      </Card>

      <Card className="grid grid-cols-3 gap-3">
        <Stat label={`เหลือ ${ymLabel(m.ym)}`} value={fmtMoney(row.left)} hint={thb(row.left)} tone={row.left >= 0 ? "var(--color-good)" : "var(--color-bad)"} />
        <Stat label="เก็บเดือนนี้" value={fmtMoney(row.save)} hint={`ซื้อ ${fmtMoney(row.buy)}`} tone={row.save >= 0 ? "var(--color-good)" : "var(--color-bad)"} />
        <Stat label="เก็บสะสม" value={fmtMoney(row.cum)} hint={`เป้าฉุกเฉิน ${fmtMoney(emergencyTarget)}`} tone="var(--color-accent)" />
      </Card>

      {/* The flow */}
      <section aria-label="ลำดับการใช้เงิน">
        <SectionTitle right={<span>แตะแต่ละขั้นเพื่อดูรายละเอียด</span>}>เงินไหลไปไหน · {ymLabel(m.ym)}</SectionTitle>
        <div className="mb-3">
          <Bar
            total={Math.max(s.income, 1)}
            parts={[
              ["fixed", row.fixed],
              ["debt", s.debtMXN],
              ["buy", Math.min(row.buy, Math.max(0, row.left))],
              ["save", Math.max(0, row.save)],
            ]}
          />
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-dim">
            {Object.entries(SEG).map(([k, v]) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: v.color }} /> {v.label}
              </span>
            ))}
          </div>
        </div>

        <Node n="1" icon={Wallet} title="รายรับ" amount={fmtMoney(s.income)} tone="var(--color-accent)" sub={thb(s.income)} open={open === "in"} onToggle={() => setOpen(open === "in" ? "" : "in")}>
          {[...m.income, ...(m.routineIncome || [])].map((it) => (
            <Row key={it.id} name={it.name || "รายได้"} value={fmtMoney(Number(it.amount) || 0, it.cur)} />
          ))}
        </Node>
        <Arrow label="หักค่าใช้จ่ายที่ต้องจ่ายทุกเดือนก่อน" />
        <Node n="2" icon={Home} title="ค่าใช้จ่ายประจำ" amount={"−" + fmtMoney(row.fixed)} tone="var(--color-dim)" sub="ค่าเช่า ยูทิลิตี้ และอื่น ๆ" open={open === "fixed"} onToggle={() => setOpen(open === "fixed" ? "" : "fixed")}>
          {m.spend.filter((it) => it.cat !== "เก็บ").map((it) => (
            <Row key={it.id} name={`${it.name || it.cat} · ${it.cat}`} value={fmtMoney(Number(it.amount) || 0, it.cur)} />
          ))}
        </Node>
        <Arrow label="ผ่อนหนี้ไทยตามงวด" />
        <Node n="3" icon={Landmark} title="ผ่อนหนี้" amount={"−" + fmtMoney(s.debtMXN)} tone="var(--color-bad)" sub={`${fmtMoney(s.debtTHB, "THB")} · โอนไปไทย ${fmtMoney(s.transferTHB, "THB")}`} open={open === "debt"} onToggle={() => setOpen(open === "debt" ? "" : "debt")}>
          {Object.entries(m.debts)
            .filter(([, v]) => v > 0)
            .map(([id, v]) => (
              <Row key={id} name={debtName[id] || id} value={fmtMoney(v, "THB")} />
            ))}
          {endingThisMonth.length ? <div className="mt-1.5 text-xs text-good">🎉 เดือนนี้ผ่อนงวดสุดท้าย: {endingThisMonth.map((d) => d.name).join(", ")}</div> : null}
        </Node>
        <Arrow label="สิ่งที่เหลือ = เงินที่เลือกได้ว่าจะทำอะไร" />
        <Node n="4" icon={PiggyBank} title="เงินเหลือ" amount={fmtMoney(row.left)} tone={row.left >= 0 ? "var(--color-good)" : "var(--color-bad)"} sub={`แบ่ง: เก็บ ≥ ${SAVE_SHARE * 100}% · ซื้อของ ≤ ${(1 - SAVE_SHARE) * 100}%`} open={open === "left"} onToggle={() => setOpen(open === "left" ? "" : "left")}>
          {s.savings > 0 ? <Row name="เก็บไว้ในแผน Money แล้ว" value={fmtMoney(s.savings)} dim /> : null}
          <Row name={`เก็บอย่างน้อย ${SAVE_SHARE * 100}%`} value={fmtMoney(Math.max(0, row.left) * SAVE_SHARE)} />
          <Row name={`ซื้อของได้ไม่เกิน ${(1 - SAVE_SHARE) * 100}%`} value={fmtMoney(Math.max(0, row.left) * (1 - SAVE_SHARE))} />
          <Row name="งบซื้อสะสม (รวมเดือนก่อนที่ไม่ได้ใช้)" value={fmtMoney(row.budget)} />
          {overBuy ? (
            <div className="mt-1.5 text-xs text-warn">⚠️ แผนซื้อเดือนนี้เกินงบซื้อสะสม ควรเลื่อนบางชิ้น</div>
          ) : row.buy > 0 ? (
            <div className="mt-1.5 text-xs text-good">✓ อยู่ในงบ · เหลืองบซื้อ {fmtMoney(row.budget - row.buy)}</div>
          ) : null}
        </Node>
        <Arrow label="ตามแผนซื้อในแท็บแผน" />
        <Node n="5" icon={ShoppingBag} title="ซื้อของตามแผน" amount={"−" + fmtMoney(row.buy)} tone="var(--color-warn)" sub={buys[m.ym]?.list.map((x) => x.title).join(" · ") || "ไม่มีแผนซื้อเดือนนี้"} open={open === "buy"} onToggle={() => setOpen(open === "buy" ? "" : "buy")}>
          {buys[m.ym]?.list.length ? (
            buys[m.ym].list.map((x, i) => (
              <div key={i} className="py-1">
                <Row name={x.title} value={fmtMoney(x.amt)} />
                {x.note ? <div className="whitespace-pre-line text-xs text-dim">{x.note}</div> : null}
              </div>
            ))
          ) : (
            <div className="text-dim">ไม่มี · เก็บทั้งหมด</div>
          )}
        </Node>
        <Arrow label="ที่เหลือทั้งหมดเก็บ" />
        <Node n="6" icon={ShieldCheck} title="เก็บ" amount={fmtMoney(row.save)} tone={row.save >= 0 ? "var(--color-good)" : "var(--color-bad)"} sub={`สะสม ${fmtMoney(row.cum)} / เป้า ${fmtMoney(emergencyTarget)}`} open={open === "save"} onToggle={() => setOpen(open === "save" ? "" : "save")}>
          <div className="mb-1 h-2 w-full overflow-hidden rounded-full bg-card">
            <div className="h-full bg-good" style={{ width: `${Math.min(100, Math.max(0, (row.cum / emergencyTarget) * 100))}%` }} />
          </div>
          <div className="text-xs text-dim">
            เงินฉุกเฉิน = ({fmtMoney(data.rows[0].fixed)} ค่าใช้จ่าย + {fmtMoney(data.rows[0].s.debtMXN)} หนี้) × {EMERGENCY_MONTHS} เดือน ·{" "}
            {reachIdx >= 0 ? `ถึงเป้า ${ymLabel(data.rows[reachIdx].m.ym)}` : "ยังไม่ถึงภายใน 12 เดือน"}
          </div>
        </Node>
      </section>

      {/* Monthly checklist */}
      <Card>
        <SectionTitle right={<span>{checks.filter((c) => todo.some((t) => t.id === c)).length}/{todo.length}</span>}>ต้องทำเดือน {ymLabel(m.ym)}</SectionTitle>
        <div className="flex flex-col gap-1.5">
          {todo.map((t) => {
            const on = checks.includes(t.id);
            return (
              <button key={t.id} type="button" onClick={() => toggle(t.id)} className="flex items-center gap-2.5 rounded-lg px-1 py-1 text-left text-sm hover:bg-inner">
                <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md border", on ? "border-good/50 bg-good/15 text-good" : "border-line-strong")}>
                  {on ? <Check className="h-3.5 w-3.5" /> : null}
                </span>
                <span className={cn(on && "text-dim line-through")}>{t.text}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Rules = the "lesson summary" */}
      <Card>
        <SectionTitle right={<span>แตะเพื่อดูว่าทำไม</span>}>
          <span className="inline-flex items-center gap-1.5">
            <Lightbulb className="h-4 w-4 text-warn" /> กฎ 5 ข้อ
          </span>
        </SectionTitle>
        <ol className="flex flex-col gap-2">
          {RULES.map((r, i) => (
            <li key={i}>
              <button type="button" onClick={() => setRule(rule === i ? null : i)} aria-expanded={rule === i} className="flex w-full items-start gap-2.5 rounded-lg bg-inner/60 px-3 py-2 text-left">
                <span className="num mt-0.5 text-xs font-bold text-accent">{i + 1}</span>
                <r.icon className="mt-0.5 h-4 w-4 shrink-0 text-dim" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{r.t}</span>
                  <span className="block text-xs text-accent">{r.now}</span>
                  {rule === i ? <span className="mt-1 block text-xs text-dim">ทำไม: {r.why}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </Card>

      {/* Debt roadmap */}
      <Card>
        <SectionTitle right={<span>เรียงตามลำดับที่ควรโปะ</span>}>แผนปิดหนี้</SectionTitle>
        {data.debts.length === 0 ? <Empty>ไม่มีหนี้ 🎉</Empty> : null}
        <ol className="relative flex flex-col gap-3 border-l border-line pl-4">
          {data.debts.map((d, i) => (
            <li key={d.id} className="relative">
              <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-bg" style={{ background: i === 0 ? "var(--color-bad)" : "var(--color-line-strong)" }} />
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                {d.name} {d.apr != null ? <Chip tone={Number(d.apr) >= 20 ? "bad" : "dim"}>ดอก {d.apr}%</Chip> : null}
                {i === 0 ? <Chip tone="accent">โปะก้อนนี้ก่อน</Chip> : null}
              </div>
              <div className="num text-xs text-dim">
                คงเหลือ {fmtMoney(Number(d.balance) || 0, "THB")} · ผ่อน {fmtMoney(Number(d.monthly) || 0, "THB")}/เดือน · หมด {d.payoff ? ymLabel(d.payoff) : "เกิน 12 เดือน"}
              </div>
            </li>
          ))}
        </ol>
      </Card>

      {/* 12-month table */}
      <Card className="p-0">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="ตารางสรุปรายเดือน เลื่อนซ้ายขวาได้">
          <table className="num w-full text-xs">
            <thead className="text-dim">
              <tr className="border-b border-line">
                {["เดือน", "รายรับ", "ประจำ", "หนี้", "เหลือ", "ซื้อ", "เก็บ", "สะสม"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-2.5 py-2 text-right font-semibold first:text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.m.ym} onClick={() => setSel(r.m.ym)} className={cn("cursor-pointer border-b border-line last:border-0 hover:bg-inner", r.m.ym === sel && "bg-inner")}>
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-left">{ymLabel(r.m.ym)}</td>
                  <td className="px-2.5 text-right">{fmtMoney(r.s.income)}</td>
                  <td className="px-2.5 text-right text-dim">{fmtMoney(r.fixed)}</td>
                  <td className="px-2.5 text-right text-bad">{fmtMoney(r.s.debtMXN)}</td>
                  <td className="px-2.5 text-right">{fmtMoney(r.left)}</td>
                  <td className="px-2.5 text-right text-warn">{r.buy ? fmtMoney(r.buy) : "–"}</td>
                  <td className={cn("px-2.5 text-right", r.save < 0 ? "text-bad" : "text-good")}>{fmtMoney(r.save)}</td>
                  <td className="px-2.5 text-right text-accent">{fmtMoney(r.cum)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-center text-[11px] text-faint">ตัวเลขทั้งหมดเป็น MXN ตามเรทของแต่ละเดือนใน Money · แผนซื้อดึงจากแท็บแผน (หมวด "ซื้อของ" ที่มี ≈$ ในชื่อ)</p>
    </div>
  );
}
