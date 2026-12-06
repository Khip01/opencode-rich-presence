(() => {
    const registrations = new Map();
    const durations = [3000, 2700, 2400, 2700, 2800, 3200];

    // Context gauges render block characters. Mark those lines so the stylesheet
    // can use a font stack that has real block glyphs. The base class must
    // survive, so only the marker class is toggled.
    function markGauge(element, text) {
        element.classList.toggle("is-gauge", /[\u2588\u2591]/.test(text));
    }

    function livePreview(preview, data) {
        if (!preview || !data || !Array.isArray(data.states) || data.states.length === 0) return;
        registrations.get(preview)?.();

        const details = preview.querySelector(".discord-preview-details");
        const state = preview.querySelector(".discord-preview-state");
        if (!details || !state) return;

        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
        const scenes = data.states;
        const initial = Math.max(0, scenes.findIndex((scene) => scene.key === data.initialState));
        let index = initial;
        let timer = null;
        let swapTimer = null;
        let visible = true;
        let disposed = false;
        let observer = null;

        function setState(scene, animate) {
            if (!scene) return;
            const update = () => {
                details.textContent = scene.details;
                state.textContent = scene.state;
                markGauge(details, scene.details);
                markGauge(state, scene.state);
                details.classList.remove("is-swapping");
                state.classList.remove("is-swapping");
                preview.dataset.liveState = scene.key;
                preview.setAttribute("aria-label", `Discord Rich Presence preview, ${scene.key}`);
            };

            window.clearTimeout(swapTimer);
            if (!animate || reduce.matches) {
                update();
                return;
            }
            details.classList.add("is-swapping");
            state.classList.add("is-swapping");
            swapTimer = window.setTimeout(update, 170);
        }

        function stop() {
            window.clearTimeout(timer);
            timer = null;
        }

        function schedule() {
            if (disposed || reduce.matches || !visible || document.hidden || timer) return;
            timer = window.setTimeout(() => {
                timer = null;
                index = (index + 1) % scenes.length;
                setState(scenes[index], true);
                schedule();
            }, durations[index % durations.length]);
        }

        function start() {
            if (!disposed) schedule();
        }

        const onVisibility = () => {
            if (document.hidden) stop();
            else start();
        };
        const onReduce = () => {
            stop();
            setState(scenes[initial], false);
            if (!reduce.matches) start();
        };

        setState(scenes[initial], false);
        document.addEventListener("visibilitychange", onVisibility);
        reduce.addEventListener?.("change", onReduce);

        if (typeof IntersectionObserver === "function") {
            observer = new IntersectionObserver((entries) => {
                visible = entries.some((entry) => entry.isIntersecting);
                if (visible) start();
                else stop();
            }, { threshold: 0.15 });
            observer.observe(preview);
        } else {
            start();
        }

        const cleanup = () => {
            disposed = true;
            stop();
            window.clearTimeout(swapTimer);
            observer?.disconnect();
            document.removeEventListener("visibilitychange", onVisibility);
            reduce.removeEventListener?.("change", onReduce);
            registrations.delete(preview);
        };
        registrations.set(preview, cleanup);
        return cleanup;
    }

    function cleanupLivePreviews(root) {
        for (const [preview, cleanup] of registrations) {
            if (!root || root.contains(preview) || !document.documentElement.contains(preview)) cleanup();
        }
    }

    window.ORP = {
        ...(window.ORP || {}),
        livePreview,
        cleanupLivePreviews,
    };
})();
