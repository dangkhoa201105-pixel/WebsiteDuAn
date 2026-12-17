"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BookCard, ChatResult, RentalOption } from "@/lib/ai/contracts";
import styles from "./chat-widget.module.css";

type Entry = { role: "user" | "assistant"; text: string; result?: ChatResult };
const money = (value: number) => value.toLocaleString("vi-VN") + "đ";
const prompts = ["Sách giúp cải thiện khả năng tập trung", "Mua sách dưới 200k", "Thuê ebook 5 ngày dưới 100k"];
const modes = { ANY: "Mọi hình thức", PURCHASE: "Mua", RENT_ONLINE: "Thuê ebook", RENT_OFFLINE: "Thuê bản in" };
function RentalLine({ option, label }: { option: RentalOption | null; label: string }) {
  if (!option) return null;
  return <div className={styles.price}><b>{label} {option.days} ngày:</b> {money(option.due)} trả trước
    {!option.available && <span> · Chưa thể thuê</span>}
    {option.deposit > 0 && <small>Phí {money(option.fee)} · Khoản trả thêm {money(option.deposit)} · Hoàn {money(option.refundIfOnTime)} nếu đúng hạn và hợp lệ.</small>}
  </div>;
}
function Recommendation({ book, criteria }: { book: BookCard; criteria?: ChatResult["criteria"] }) {
  const budget = criteria?.maxBudget;
  const chosen = (amount: number, mode: NonNullable<ChatResult["criteria"]>["mode"]) =>
    (criteria?.mode === "ANY" || criteria?.mode === mode) && (budget === undefined || amount <= budget);
  return <article className={styles.book}>
    <div className={styles.bookHead}>
      {/* eslint-disable-next-line @next/next/no-img-element -- catalog URLs are dynamic like existing homepage */}
      {book.coverUrl && /^https?:\/\//i.test(book.coverUrl) ? <img src={book.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <div className={styles.placeholder} aria-hidden="true">B</div>}
      <div><h3>{book.title}</h3><p>{book.author} · {book.category}</p></div>
    </div>
    <p className={styles.desc}>{book.description || "Chưa có mô tả."}</p>
    {book.salePrice > 0 && <div className={styles.price}><b>Mua{chosen(book.salePrice,"PURCHASE")&&book.saleStock>0?" ✓":""}:</b> {money(book.salePrice)} · {book.saleStock > 0 ? "Còn hàng" : "Hết hàng"}</div>}
    <RentalLine label={book.online && chosen(book.online.due,"RENT_ONLINE") && book.online.available ? "Ebook ✓" : "Ebook"} option={book.online}/>
    <RentalLine label={book.offline && chosen(book.offline.due,"RENT_OFFLINE") && book.offline.available ? "Bản in ✓" : "Bản in"} option={book.offline}/>
    <a className={styles.bookLink} href={`/?q=${encodeURIComponent(book.title)}#catalog`}>Xem trong danh mục ↗</a>
  </article>;
}
export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [login, setLogin] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: "nearest" }); }, [open, entries, loading]);
  useEffect(() => () => controller.current?.abort(), []);
  const send = async (value: string) => {
    const message = value.trim();
    if (!message || busyRef.current) return;
    busyRef.current = true;
    const history = entries.slice(-6).map(entry => ({ role: entry.role, text: (entry.result?.books.length ? entry.text + "\nCác sách: " + entry.result.books.map(b=>b.title).join("; ") : entry.text).slice(0, 1000) }));
    setInput(""); setError(""); setLogin(false); setLoading(true);
    setEntries(prev => [...prev, { role: "user", text: message }]);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const res = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, history }), signal: abort.signal });
      const data = await res.json();
      if (!res.ok) {
        setLogin(res.status === 401);
        throw new Error(data.message || "Không thể kết nối.");
      }
      const result = data as ChatResult;
      setEntries(prev => [...prev, { role: "assistant", text: result.reply, result }]);
    } catch (err) {
      if (!abort.signal.aborted) { setError(err instanceof Error ? err.message : "Không thể kết nối."); setInput(message); setEntries(prev => prev.slice(0, -1)); }
    } finally {
      busyRef.current = false; setLoading(false);
    }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void send(input); };
  if (process.env.NEXT_PUBLIC_BOOKNEST_AI_ENABLED !== "true") return null;
  return <aside className={styles.widget} aria-label="Trợ lý tư vấn sách">
    {open && <section className={styles.panel} aria-label="BookNest AI" onKeyDown={e=>{if(e.key==="Escape")setOpen(false);}}>
      <header className={styles.header}>
        <span className={styles.mark} aria-hidden="true">B</span>
        <div><strong>BookNest AI</strong><small>Trợ lý tìm sách thông minh</small></div>
        <button type="button" title="Bắt đầu cuộc trò chuyện mới" aria-label="Cuộc trò chuyện mới" disabled={loading} onClick={()=>{setEntries([]);setError("");setInput("");setLogin(false);}}>↻</button>
        <button type="button" aria-label="Đóng trợ lý" onClick={()=>setOpen(false)}>×</button>
      </header>
      <div className={styles.messages} role="log" aria-live="polite">
        <div className={styles.bot}>Chào bạn! Bạn muốn đọc gì hôm nay? Hãy kể mình về sở thích, mục tiêu và ngân sách cho mỗi cuốn.</div>
        {!entries.length && <div className={styles.suggestions}>{prompts.map(p=><button key={p} type="button" disabled={loading} onClick={()=>void send(p)}>{p}</button>)}</div>}
        {entries.map((entry,i)=><div className={entry.role==="user"?styles.user:styles.bot} key={i}>
          {entry.text}
          {entry.result?.criteria && <div className={styles.filters}>
            {entry.result.criteria.query && <span>Chủ đề: {entry.result.criteria.query}</span>}
            <span>{modes[entry.result.criteria.mode]} · {entry.result.criteria.days} ngày</span>
            {entry.result.criteria.maxBudget!==undefined && <span>Ngân sách/cuốn: {money(entry.result.criteria.maxBudget)}</span>}
            <span>{entry.result.criteria.availableOnly ? "Có sẵn" : "Kể cả hết hàng"} · {entry.result.retrieval==="hybrid"?"Ngữ nghĩa + từ khóa":"Từ khóa"}</span>
            {entry.result.capped && <span>Đang giới hạn tìm kiếm trong 1.000 đầu sách.</span>}
          </div>}
          {entry.result?.books.map(book=><Recommendation key={book.id} book={book} criteria={entry.result?.criteria}/>)}
        </div>)}
        {loading && <div className={styles.bot}>Đang tra cứu danh mục…</div>}
        {error && <div role="alert" className={styles.error}>{error} {login && <a href="/login?next=%2F">Đăng nhập</a>}</div>}
        <div ref={end}/>
      </div>
      <form onSubmit={submit} className={styles.form}>
        <input value={input} onChange={e=>setInput(e.target.value)} maxLength={700} placeholder="Ví dụ: sách quản lý thời gian dưới 150k" aria-label="Tin nhắn"/>
        <button type="submit" disabled={loading||!input.trim()} aria-label="Gửi tin nhắn">↑</button>
      </form>
      <p className={styles.note}>Tin nhắn được gửi tới Gemini để tư vấn. Không nhập dữ liệu cá nhân. ✓ = hình thức phù hợp bộ lọc và có sẵn. Giá chốt tại giỏ hàng.</p>
    </section>}
    <button type="button" className={styles.launcher} aria-expanded={open} onClick={()=>setOpen(v=>!v)}><span aria-hidden="true">✦</span> {open?"Đóng trợ lý":"Hỏi BookNest AI"}</button>
  </aside>;
}
