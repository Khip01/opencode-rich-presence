const list = document.querySelector("#template-list");
const count = document.querySelector("#template-count");
const railVersion = document.querySelector("#rail-version");
const copyButton = document.querySelector("[data-copy]");
const payload = document.querySelector("#payload");

function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function buildDiscordPreview(item, compact = false) {
    const data = item.discordPreview || {};
    const preview = node("div", `discord-profile-preview${compact ? " compact" : ""}`);
    const tabs = node("div", "discord-profile-tabs");
    tabs.setAttribute("aria-hidden", "true");
    tabs.append(node("span", null, "Board"));
    tabs.append(node("span", "active", "Activity"));
    tabs.append(node("span", null, "Wishlist"));
    const label = node("div", "discord-current-label", "Current activity");
    const card = node("div", "discord-activity-card");
    const top = node("div", "discord-card-top");
    top.append(node("span", null, data.activity || "Playing"), node("span", "discord-menu", "•••"));
    const content = node("div", "discord-card-content");
    const art = node("div", "discord-app-art");
    const image = node("img");
    image.src = "assets/discord-opencode-art.svg";
    image.alt = "";
    art.append(image);
    const copy = node("div", "discord-card-copy");
    copy.append(node("strong", null, data.appName || "OpenCode"));
    copy.append(node("span", "discord-preview-details", data.details || "OpenCode session"));
    copy.append(node("span", "discord-preview-state", data.state || "Working"));
    const time = node("span", "discord-card-time");
    const gamepad = node("img", "gamepad");
    gamepad.src = "assets/discord-gamepad.svg";
    gamepad.alt = "";
    time.append(gamepad, ` ${data.elapsed || "5:12"}`);
    copy.append(time);
    content.append(art, copy);
    card.append(top, content);
    preview.append(tabs, label, card);
    return preview;
}

function authorLine(author) {
    const line = node("p", "tpl-by");
    line.append("by ");
    const link = node("a", null, author.name);
    link.href = `https://github.com/${author.github}`;
    link.target = "_blank";
    link.rel = "noreferrer";
    line.append(link);
    return line;
}

// A compact tile for the overview page: a small Discord preview plus the name
// and author. The full card with actions lives in the catalog itself.
function buildTile(item) {
    const tile = node("li", "tpl-tile");
    const link = node("a", "tpl-tile-link");
    link.href = `templates/#${item.id}`;

    const previewWrap = node("div", "tpl-tile-preview");
    previewWrap.append(buildDiscordPreview(item, true));
    link.append(previewWrap);

    const title = node("p", "tpl-tile-title");
    title.append(node("span", null, item.name));
    const by = node("p", "tpl-tile-by");
    by.append("by ");
    by.append(node("span", null, item.author.name));
    const origin = ["human", "hybrid"].includes(item.origin) ? item.origin : "ai";
    const badge = node("span", `origin-badge origin-${origin}`);
    badge.textContent = origin === "human" ? "Hand-forged" : origin === "hybrid" ? "Human-tuned" : "AI-forged";
    by.append(badge);
    link.append(title, by);
    tile.append(link);
    return tile;
}

async function loadCatalog() {
    try {
        const response = await fetch("generated/catalog.json");
        if (!response.ok) throw new Error("catalog unavailable");
        const data = await response.json();
        const templates = Array.isArray(data.templates) ? data.templates : [];

        if (railVersion && data.projectVersion) railVersion.textContent = `v${data.projectVersion}`;

        list.replaceChildren();
        list.setAttribute("aria-busy", "false");
        startFeaturedPreview(templates);

        if (templates.length === 0) {
            list.append(node("li", "tpl-empty", "No templates yet."));
            return;
        }

        const rows = [];
        // The maintainer's own template leads the grid, then the rest of the
        // catalog fills the remaining tiles.
        const featured = templates.find((entry) => entry.origin === "human");
        const ordered = featured
            ? [featured, ...templates.filter((entry) => entry.id !== featured.id)]
            : templates;
        for (const item of ordered.slice(0, 9)) {
            const tile = buildTile(item);
            tile.classList.add("reveal");
            rows.push(tile);
            list.append(tile);
            window.ORP?.livePreview?.(tile.querySelector(".discord-profile-preview"), item.discordPreview);
        }
        window.ORP?.reveal(rows);

        if (count) {
            count.textContent = `${templates.length} template${templates.length === 1 ? "" : "s"}`;
        }
    } catch {
        list.replaceChildren(node("li", "tpl-empty", "The catalog could not be loaded. Try the templates page."));
        list.setAttribute("aria-busy", "false");
    }
}

function startFeaturedPreview(items) {
    if (!payload || !Array.isArray(items) || items.length === 0) return;
    const item = items.find((entry) => entry.id === "compact-stats") || items[0];
    const data = item.discordPreview;
    const details = payload.querySelector(".discord-preview-details");
    const state = payload.querySelector(".discord-preview-state");
    if (details) details.textContent = data.details;
    if (state) state.textContent = data.state;
    window.ORP?.livePreview?.(payload, data);
}

if (copyButton) {
    copyButton.addEventListener("click", async () => {
        const source = document.getElementById(copyButton.dataset.copy);
        if (!source) return;
        const original = copyButton.textContent;
        try {
            await navigator.clipboard.writeText(source.textContent.trim());
            copyButton.textContent = "Copied";
        } catch {
            copyButton.textContent = "Select and copy";
        }
        setTimeout(() => {
            copyButton.textContent = original;
        }, 1600);
    });
}

loadCatalog();
