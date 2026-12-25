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
