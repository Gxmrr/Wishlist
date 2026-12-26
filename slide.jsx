import {GlassButton} from "./vendor/liquid-glass/glass-button";
import {GlassTabs} from "./vendor/liquid-glass/glass-tabs";
import {GlassActionButton} from "./vendor/liquid-glass/glass-action-button";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {GlassSlideToConfirm} from "./vendor/liquid-glass/glass-slide-to-confirm";

export function mountSlide(container, openGifts) {
  const root = createRoot(container);
  let navigation;
  container.parentElement.classList.add("glass-ready");

  function confirm() {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    navigation = window.setTimeout(openGifts, reducedMotion ? 0 : 390);
  }

  flushSync(() => {
    root.render(
      <GlassSlideToConfirm
        size={container.clientWidth < 345 ? "lg" : "xl"}
        fill={false}
        fillClassName="bg-white text-neutral-900"
        successLabel="Открываем"
        onConfirm={confirm}
      >
        К подаркам
      </GlassSlideToConfirm>
    );
  });
  return () => {
    window.clearTimeout(navigation);
    root.unmount();
    container.parentElement.classList.remove("glass-ready");
  };
}

export function mountReserve(container, onAction, change, onActionError) {
  const root = createRoot(container);
  root.render(
    <GlassActionButton
      material="tinted"
      className="bg-white text-neutral-950 data-[state=success]:bg-[#34d478]"
      pendingLabel="Бронируем"
      successLabel="В резерве"
      onAction={onAction}
      onActionError={onActionError}
      sweep={{
        from: "center",
        colors: ["#16bf66", "#91ffc0", "#008944", "#ceffde"],
        change,
      }}
    >
      Забронировать
    </GlassActionButton>
  );
  return () => root.unmount();
}

function glyph(name) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><use href={"#" + name}/></svg>;
}

export function mountCopy(container, onCopy) {
  const label = container.textContent.trim();
  createRoot(container).render(
    <GlassButton id="copy-link" onClick={onCopy}>{label}</GlassButton>
  );
}

export function mountMarket(container) {
  const link = container.querySelector("a");
  const tag = link.querySelector(".market-tag");
  const root = createRoot(container);
  root.render(
    <GlassButton asChild icon={glyph("external")}>
      <a className="market" href={link.href} target={link.target} rel={link.rel}
        aria-label={link.getAttribute("aria-label")}>
        {/* Keep the existing logo, including its load and fallback handlers. */}
        <span ref={node => { if (node) node.append(tag); }} />
      </a>
    </GlassButton>
  );
  return () => root.unmount();
}

export function mountHeader(container, openAppearance, openEditor) {
  const root = createRoot(container);
  return label => root.render(<>
    <GlassButton id="theme-button" aria-label="Оформление" title="Оформление" aria-haspopup="dialog"
      icon={glyph("palette")} iconPosition="start" onClick={openAppearance}>
      <span className="action-label">Оформление</span>
    </GlassButton>
    <GlassButton id="editor-button" aria-label={label} title={label} aria-haspopup="dialog"
      icon={glyph("lock")} iconPosition="start" onClick={openEditor}>
      <span className="action-label">{label}</span>
    </GlassButton>
  </>);
}

function tabRoot(container, onChange) {
  const root = createRoot(container);
  const label = container.getAttribute("aria-label");
  container.removeAttribute("role");
  container.removeAttribute("aria-label");
  container.classList.add("glass-tabs");
  return (value, options) => root.render(
    <GlassTabs aria-label={label} size="lg" options={options} value={value} onValueChange={onChange}/>
  );
}

export function mountFilters(container, onChange) {
  const draw = tabRoot(container, onChange);
  return (value, count) => draw(value, [
    {value:"all", label:<span>Все <span id="all-count">{count}</span></span>},
    {value:"available", label:"Свободные"},
    {value:"reserved", label:"В резерве"},
  ]);
}

export function mountModes(container, labels, onChange) {
  const draw = tabRoot(container, onChange);
  // The lens serializes SVGs into standalone images, so their paths must be inline.
  const shapes = {
    light: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
    dark: <path d="M21 13A9 9 0 0 1 11 3a7.5 7.5 0 1 0 10 10Z"/>,
    auto: <><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
  };
  const options = Object.entries(labels).map(([value,label]) => ({
    value, label,
    icon: <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[value]}</svg>,
  }));
  let current;
  return value => {
    if (value === current) return;
    current = value;
    draw(value, options);
  };
}
