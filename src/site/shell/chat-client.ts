function setupChat() {
  const root = document.querySelector<HTMLElement>("#vq-chat");
  if (!root || root.dataset.ready) return;
  root.dataset.ready = "true";
  const panel = root.querySelector<HTMLElement>("#vq-chat-panel")!,
    launcher = root.querySelector<HTMLButtonElement>(".vq-chat-launch")!,
    log = root.querySelector<HTMLElement>(".vq-chat-messages")!,
    input = root.querySelector<HTMLTextAreaElement>("textarea")!,
    form = root.querySelector<HTMLFormElement>("form")!,
    status = root.querySelector<HTMLElement>(".vq-chat-status")!;
  let conversationId = "",
    busy = false,
    pending: {
      conversationId: string;
      requestId: string;
      message: string;
    } | null = null;
  const buttons = () =>
    root.querySelectorAll<HTMLButtonElement>(
      "button:not(.vq-chat-launch):not([data-close]):not([data-expand])",
    );
  function working(value: boolean) {
    busy = value;
    buttons().forEach((b) => (b.disabled = value));
    input.disabled = value;
  }
  async function api(path: string, method = "POST", body?: unknown) {
    const r = await fetch("/api/chat/" + path, {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(120000),
    });
    if (!(r.headers.get("content-type")||"").includes("application/json")) throw new Error("Máy chủ trả phản hồi không hợp lệ.");
    const data = (await r.json()) as any;
    if (!r.ok) throw new Error(data.error || "Không thể kết nối.");
    return data;
  }
  function append(
    role: string,
    text: string,
    sources: { title: string; url: string }[] = [],
    actions: string[] = [],
  ) {
    const node = document.createElement("div");
    node.className = "message " + role;
    const content=document.createElement("div");
    content.className="chat-answer-text";
    content.textContent=role==="assistant"?text.replace(/\([^()]*\b[a-f0-9]{64}\b[^()]*\)/gi,"").replace(/\b[a-f0-9]{64}\b/gi,""):text;
    const author=document.createElement("span");author.className="chat-author";author.textContent=role==="assistant"?"Vinh Quang Auto":"Bạn";node.appendChild(author);
    node.appendChild(content);
    const refs=document.createElement("details");refs.className="chat-source-list";
    const label=document.createElement("summary");label.textContent="Nguồn tham khảo ("+sources.length+")";refs.appendChild(label);
    for (const source of sources) {
      if (!source.url.startsWith("/") || source.url.startsWith("//") || source.url.includes("\\")) continue;
      const a = document.createElement("a");
      a.href = source.url;
      a.textContent = source.title;
      refs.appendChild(a);
    }
    if(refs.childElementCount>1)node.appendChild(refs);
    const links=document.createElement("div");links.className="chat-action-list";
    for (const action of [...new Set(actions)]) {
      if(action!=="booking_form"&&action!=="contact_service")continue;
      const a = document.createElement("a");
      a.href =
        action === "booking_form"
          ? root!.dataset.booking!
          : root!.dataset.contact!;
      a.textContent =
        action === "booking_form" ? "Mở form đặt lịch" : "Liên hệ nhân viên";
      links.appendChild(a);
    }
    if(links.childElementCount)node.appendChild(links);
    log.appendChild(node);
    log.scrollTop = log.scrollHeight;
  }
  async function session() {
    working(true);
    status.textContent = "Đang mở hội thoại…";
    try {
      const data = await api("session");
      conversationId = data.conversationId;
      log.replaceChildren();
      if (!data.messages.length)
        append(
          "assistant",
          "Xin chào! Tôi có thể hỗ trợ bạn về dịch vụ, phụ tùng và kiến thức ô tô.",
        );
      for (const m of data.messages)
        append(m.role, m.content, m.sources, m.suggestedActions);
      status.textContent = "";
    } catch (e) {
      status.textContent = (e as Error).message;
    } finally {
      working(false);
    }
  }
  const expand=root.querySelector<HTMLButtonElement>("[data-expand]")!;
  expand.onclick=()=>{const on=panel.dataset.expanded!=="true";panel.dataset.expanded=String(on);expand.setAttribute("aria-pressed",String(on));expand.setAttribute("aria-label",on?"Thu nhỏ cửa sổ chat":"Mở rộng cửa sổ chat");};
  const mobile=window.matchMedia("(max-width:700px)");
  function setOpen(on:boolean){panel.hidden=!on;launcher.setAttribute("aria-expanded",String(on));document.documentElement.classList.toggle("vq-chat-open",on);if(on&&mobile.matches)panel.setAttribute("aria-modal","true");else panel.removeAttribute("aria-modal");}
  mobile.addEventListener("change",()=>{if(!panel.hidden)setOpen(true);});
  launcher.onclick = async () => {
    setOpen(Boolean(panel.hidden));
    if (!panel.hidden) {
      if (!conversationId) await session();
      if(mobile.matches)root.querySelector<HTMLButtonElement>("[data-close]")!.focus();else input.focus();
    }
  };
  root.querySelector<HTMLButtonElement>("[data-close]")!.onclick = () => {
    setOpen(false);
    launcher.focus();
  };
  root.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !panel.hidden && mobile.matches) {
      const focusable=Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled),textarea:not(:disabled),a[href],summary,[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
      const first=focusable[0],last=focusable.at(-1);
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
    }
    if (e.key === "Escape") {
      setOpen(false);
      launcher.focus();
    }
  });
  async function send() {
    if (busy || !input.value.trim()) return;
    if (!conversationId) {
      await session();
      if (!conversationId) return;
    }
    const message = input.value.trim();
    if (
      !pending ||
      pending.message !== message ||
      pending.conversationId !== conversationId
    ) {
      pending = { conversationId, requestId: crypto.randomUUID(), message };
      append("user", message);
    }
    working(true);
    status.textContent = "Đang tra cứu…";
    try {
      const data = await api("message", "POST", pending);
      append("assistant", data.answer, data.sources, data.suggestedActions);
      input.value = "";
      pending = null;
      status.textContent = "";
    } catch (e) {
      status.textContent = (e as Error).message + " Nhấn Gửi để thử lại.";
    } finally {
      working(false);
      input.focus();
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    void send();
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send();
    }
  };
  root.querySelectorAll<HTMLButtonElement>("[data-question]").forEach(
    (b) =>
      (b.onclick = () => {
        input.value = b.dataset.question!;
        void send();
      }),
  );
  root.querySelector<HTMLButtonElement>("[data-new]")!.onclick = async () => {
    working(true);
    try {
      const data = await api("new");
      conversationId = data.conversationId;
      pending = null;
      log.replaceChildren();
      append("assistant","Bạn cần tư vấn về triệu chứng xe, bảo dưỡng hay dịch vụ?");
      status.textContent = "Đã mở hội thoại mới.";
    } catch (e) {
      status.textContent = (e as Error).message;
    } finally {
      working(false);
    }
  };
  root.querySelector<HTMLButtonElement>("[data-delete]")!.onclick =
    async () => {
      if (!confirm("Xóa toàn bộ lịch sử chat của trình duyệt này?")) return;
      working(true);
      try {
        await api("history", "DELETE");
        conversationId = "";
        pending = null;
        await session();
        status.textContent = "Đã xóa lịch sử cũ.";
      } catch (e) {
        status.textContent = (e as Error).message;
      } finally {
        working(false);
      }
    };
}
setupChat();
document.addEventListener("astro:page-load", setupChat);
document.addEventListener("astro:before-swap",()=>document.documentElement.classList.remove("vq-chat-open"));
