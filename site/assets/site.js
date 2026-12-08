(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const progress = document.querySelector("#scroll-progress");

    const COPY_ICON_PATHS = {
        copy: "M8 8h10v10H8z M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
        check: "M5 12l4 4L19 6",
    };
    const copyResetTimers = new WeakMap();

    function copyIcon(kind) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.classList.add("button-icon");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", COPY_ICON_PATHS[kind] || COPY_ICON_PATHS.copy);
        svg.append(path);
        return svg;
    }

    function renderCopyButton(button, kind, label) {
        const text = document.createElement("span");
        text.className = "button-label";
        text.textContent = label;
        button.replaceChildren(copyIcon(kind), text);
    }

    function clearCopyResetTimer(button) {
        const timer = copyResetTimers.get(button);
        if (timer === undefined) return;
        window.clearTimeout(timer);
        copyResetTimers.delete(button);
    }

    function restoreCopyButton(button) {
        clearCopyResetTimer(button);
        renderCopyButton(button, "copy", button.dataset.copyLabel || "Copy");
        button.classList.remove("is-copied");
        button.setAttribute("aria-label", button.dataset.copyAriaLabel || button.dataset.copyLabel || "Copy");
        if (button.dataset.copyTooltip) button.dataset.tooltip = button.dataset.copyTooltip;
        else button.removeAttribute("data-tooltip");
    }

    function configureCopyButton(button, label, { ariaLabel = label, tooltip = "" } = {}) {
        if (!button) return button;
        clearCopyResetTimer(button);
        button.dataset.copyLabel = label;
        button.dataset.copyAriaLabel = ariaLabel;
        if (tooltip) {
            button.dataset.copyTooltip = tooltip;
            button.dataset.tooltip = tooltip;
        } else {
            delete button.dataset.copyTooltip;
            button.removeAttribute("data-tooltip");
        }
        renderCopyButton(button, "copy", label);
        button.setAttribute("aria-label", ariaLabel);
        return button;
    }

    function setCopyButtonStatus(button, status, duration = 1800) {
        if (!button) return;
        clearCopyResetTimer(button);
        if (status === "copied") {
            renderCopyButton(button, "check", "Copied");
            button.classList.add("is-copied");
            button.setAttribute("aria-label", "Copied to clipboard");
            if (button.dataset.copyTooltip) button.dataset.tooltip = "Copied to clipboard";
        } else if (status === "failed") {
            renderCopyButton(button, "copy", "Copy failed");
            button.classList.remove("is-copied");
            button.setAttribute("aria-label", "Copy failed");
            if (button.dataset.copyTooltip) button.dataset.tooltip = "Copy failed";
        } else {
            restoreCopyButton(button);
            return;
        }
        copyResetTimers.set(button, window.setTimeout(() => {
            copyResetTimers.delete(button);
            restoreCopyButton(button);
        }, duration));
    }

    async function copyTextToClipboard(button, text, { duration = 1800 } = {}) {
        try {
            await navigator.clipboard.writeText(text);
            setCopyButtonStatus(button, "copied", duration);
            return true;
        } catch {
            setCopyButtonStatus(button, "failed", duration);
            return false;
        }
    }

    // Shared tooltip layer.
    //
    // Tooltips used to be pseudo-elements on the trigger itself. Any ancestor
    // with `overflow: auto` then clipped them, which cut the label in half
    // inside the scrolling template list. One fixed-position element on the
    // body cannot be clipped by a scroll container.
    let tip = null;
    let tipTarget = null;

    function tooltipElement() {
        if (tip) return tip;
        tip = document.createElement("div");
        tip.className = "tooltip-layer";
        tip.setAttribute("role", "tooltip");
        tip.hidden = true;
        document.body.append(tip);
        return tip;
    }

    function placeTooltip(target) {
        const element = tooltipElement();
        const text = target.getAttribute("data-tooltip");
        if (!text) {
            element.hidden = true;
            return;
        }
        element.textContent = text;
        element.hidden = false;

        // Measure first, then clamp so the label stays inside the viewport.
        const rect = target.getBoundingClientRect();
        const size = element.getBoundingClientRect();
        const gap = 8;
        const margin = 8;

        // Prefer above the trigger, but fall back to below when there is no
        // room. Anchor to the trigger edge that stays closest to the
        // viewport center so the label does not cover nearby content.
        let left;
        if (rect.left + rect.width / 2 > window.innerWidth / 2) {
            left = rect.right - size.width;
        } else {
            left = rect.left;
        }
        left = Math.min(Math.max(margin, left), window.innerWidth - size.width - margin);

        let top = rect.top - size.height - gap;
        if (top < margin) top = rect.bottom + gap;

        // A wide label above a trigger in a narrow column would cover the
        // card title. Below the trigger is the cleaner spot there.
        if (size.width > rect.width * 1.5 && top < rect.top) {
            top = rect.bottom + gap;
        }

        element.style.left = `${Math.round(left)}px`;
        element.style.top = `${Math.round(top)}px`;
    }

    function showTooltip(target) {
        tipTarget = target;
        placeTooltip(target);
    }

    function hideTooltip() {
        tipTarget = null;
        if (tip) tip.hidden = true;
    }

    document.addEventListener("pointerover", (event) => {
        const target = event.target instanceof Element
            ? event.target.closest("[data-tooltip]")
            : null;
        if (!target) {
            hideTooltip();
            return;
        }
        if (target === tipTarget) return;
        showTooltip(target);
    });

    document.addEventListener("pointerout", (event) => {
        const target = event.target instanceof Element
            ? event.target.closest("[data-tooltip]")
            : null;
        if (!target) return;
        const related = event.relatedTarget instanceof Element
            ? event.relatedTarget.closest("[data-tooltip]")
            : null;
        if (related === target) return;
        if (related) showTooltip(related);
        else hideTooltip();
    });

    document.addEventListener("focusin", (event) => {
        const target = event.target instanceof Element
            ? event.target.closest("[data-tooltip]")
            : null;
        if (target) showTooltip(target);
    });

    document.addEventListener("focusout", () => hideTooltip());

    window.addEventListener("scroll", () => {
        if (tipTarget) placeTooltip(tipTarget);
    }, { passive: true });

    window.addEventListener("resize", () => {
        if (tipTarget) placeTooltip(tipTarget);
    });

    function updateProgress() {
        if (!progress) return;
        const max = root.scrollHeight - window.innerHeight;
        const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
        progress.style.transform = `scaleX(${ratio})`;
    }

    let queued = false;
    function requestProgress() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            updateProgress();
        });
    }

    updateProgress();
    window.addEventListener("scroll", requestProgress, { passive: true });
    window.addEventListener("resize", requestProgress);

    if (!reduce.matches) {
        let pointerQueued = false;
        let pointerX = 0;
        let pointerY = 0;
        const updatePointer = () => {
            pointerQueued = false;
            root.style.setProperty("--pointer-x", `${pointerX}px`);
            root.style.setProperty("--pointer-y", `${pointerY}px`);
        };
        document.addEventListener("pointermove", (event) => {
            if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
            pointerX = event.clientX;
            pointerY = event.clientY;
            if (pointerQueued) return;
            pointerQueued = true;
            requestAnimationFrame(updatePointer);
        }, { passive: true });
        document.addEventListener("pointerleave", () => {
            root.style.setProperty("--pointer-x", "50%");
            root.style.setProperty("--pointer-y", "12%");
        });
    }

    function reveal(elements) {
        const list = Array.from(elements || []).filter((element) => element && !element.dataset.revealRegistered);
        if (list.length === 0) return;

        for (const element of list) element.dataset.revealRegistered = "1";

        if (reduce.matches || typeof IntersectionObserver !== "function") {
            for (const element of list) element.classList.add("is-visible");
            return;
        }

        try {
            const observer = new IntersectionObserver((entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    entry.target.classList.add("is-visible");
                    observer.unobserve(entry.target);
                }
            }, { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });

            list.forEach((element, index) => {
                element.style.transitionDelay = `${Math.min(index, 8) * 45}ms`;
                observer.observe(element);
            });
        } catch {
            for (const element of list) element.classList.add("is-visible");
        }
    }

    reveal(document.querySelectorAll(".reveal"));

    reduce.addEventListener?.("change", () => {
        if (!reduce.matches) return;
        for (const element of document.querySelectorAll(".reveal")) {
            element.classList.add("is-visible");
        }
    });

    const sectionLinks = Array.from(document.querySelectorAll('.rail-nav a[href^="#"], .topbar-links a[href^="#"]'));
    const sections = Array.from(document.querySelectorAll("[data-section]"));
    if ((sectionLinks.length > 0 || sections.length > 0) && typeof IntersectionObserver === "function") {
        const targets = sectionLinks
            .map((link) => ({ link, target: document.querySelector(link.getAttribute("href")) }))
            .filter((item) => item.target);

        const setActive = (id) => {
            for (const item of targets) {
                item.link.classList.toggle("is-active", item.target.id === id);
            }
        };

        const watcher = new IntersectionObserver((entries) => {
            const visible = entries
                .filter((entry) => entry.isIntersecting)
                .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
            for (const section of sections) {
                const entry = entries.find((candidate) => candidate.target === section);
                if (entry) section.classList.toggle("is-current", entry.isIntersecting);
            }
            if (visible) setActive(visible.target.id);
            else if (window.scrollY < 80) setActive(null);
        }, { rootMargin: "-30% 0px -55% 0px", threshold: [0, 0.2, 0.6] });

        for (const item of targets) watcher.observe(item.target);
        for (const section of sections) watcher.observe(section);
    }

    window.ORP = {
        reveal,
        reduce,
        configureCopyButton,
        setCopyButtonStatus,
        copyTextToClipboard,
    };
})();
