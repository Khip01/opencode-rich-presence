const list = document.querySelector("#template-list");
const status = document.querySelector("#catalog-status");
const search = document.querySelector("#template-search");
const filterField = document.querySelector("#template-filter-field");
const filterSelect = document.querySelector("#template-filter");
const pagination = document.querySelector("#template-pagination");
const workspaceBody = document.querySelector("#template-workspace-body");
const detail = document.querySelector("#template-detail");
const detailTitle = document.querySelector("#template-detail-title");
const detailClose = document.querySelector("#template-detail-close");
const detailContent = document.querySelector("#template-detail-content");
const compareBar = document.querySelector("#compare-bar");
const compareSummary = document.querySelector("#compare-summary");
const compareOpen = document.querySelector("#compare-open");
const compareClear = document.querySelector("#compare-clear");
const compareDialog = document.querySelector("#compare-dialog");
const compareGrid = document.querySelector("#compare-grid");
const railVersion = document.querySelector("#rail-version");
const jsonDialog = document.querySelector("#json-dialog");
const jsonDialogCode = document.querySelector("#json-dialog-code");
const jsonDialogCopy = document.querySelector("#json-dialog-copy");
const jsonDialogClose = document.querySelector("#json-dialog-close");
const copyInstructionsButton = document.querySelector("#copy-ai-instructions");

const STORAGE_SAVED = "orp.templates.saved";
const STORAGE_HIDDEN = "orp.templates.hidden";
const COMPARE_LIMIT = 2;
const PAGE_ROWS = 3;
const MIN_PAGE_SIZE = 3;
const PREVIEW_WIDTH = 467;
const MIN_GRID_CARD_WIDTH = 190;

const ICON_PATHS = {
    pin: "M8 2h8l1 5 3 3-4 2v7l-3-2-3 2v-7l-4-2 3-3 1-5Z",
    hide: "M2 12s3.5-5 10-5 10 5 10 5-3.5 5-10 5-10-5-10-5Z M9.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Z M4 4l16 16",
    compare: "M4 5h11v13H4z M9 8h11v13H9z",
};

const ORIGIN_LABELS = {
    human: {
        label: "Hand-crafted",
        tooltip: "Designed, reviewed, and customized by a human",
    },
    hybrid: {
        label: "Human-tuned",
        tooltip: "Started with AI, then customized and reviewed by a human",
    },
    ai: {
        label: "AI-forged",
        tooltip: "Generated end to end by AI, with no human wording pass",
    },
};

let templates = [];
let currentPage = 1;
let lastPageSize = MIN_PAGE_SIZE;
let filterMode = "";
let selectedDetailId = null;
let hasRendered = false;
let fitFrame = null;
const pageScrollPositions = new Map();

function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function readSet(key) {
    try {
        const parsed = JSON.parse(window.localStorage.getItem(key) || "[]");
        return new Set(Array.isArray(parsed) ? parsed.filter((value) => typeof value === "string") : []);
    } catch {
        return new Set();
    }
}

function writeSet(key, set) {
    try {
        window.localStorage.setItem(key, JSON.stringify([...set]));
    } catch {
        // Storage can be unavailable (private mode, quota). The UI still works
        // for the current page; marks simply do not survive a reload.
    }
}

function pruneMarks() {
    const ids = new Set(templates.map((item) => item.id));
    let changed = false;
    for (const id of [...saved]) {
        if (!ids.has(id)) {
            saved.delete(id);
            changed = true;
        }
    }
    for (const id of [...hidden]) {
        if (!ids.has(id)) {
            hidden.delete(id);
            changed = true;
        }
    }
    if (changed) {
        writeSet(STORAGE_SAVED, saved);
        writeSet(STORAGE_HIDDEN, hidden);
    }
}

const saved = readSet(STORAGE_SAVED);
const hidden = readSet(STORAGE_HIDDEN);
const compare = new Set();

function pageSize() {
    return Math.max(MIN_PAGE_SIZE, columnCount() * PAGE_ROWS);
}

function columnCount() {
    const width = list.clientWidth;
    if (width < MIN_GRID_CARD_WIDTH * 2 + 16) return 1;
    return Math.min(3, Math.floor((width + 16) / (MIN_GRID_CARD_WIDTH + 16)));
}

function matchesSearch(item) {
    const query = search.value.trim().toLowerCase();
    if (!query) return true;
    const haystack = [item.name, item.description, item.author.name, item.author.github]
        .join(" ")
        .toLowerCase();
    return haystack.includes(query);
}

function visibleTemplates() {
    let items = templates.filter(matchesSearch);
    if (filterMode === "hidden") {
        items = items.filter((item) => hidden.has(item.id));
    } else if (filterMode === "saved") {
        items = items.filter((item) => saved.has(item.id));
    } else {
        items = items.filter((item) => !hidden.has(item.id));
    }
    if (filterMode !== "hidden") {
        items = [...items].sort(
            (a, b) =>
                Number(saved.has(b.id)) - Number(saved.has(a.id)) ||
                Number(b.origin === "human") - Number(a.origin === "human") ||
                a.name.localeCompare(b.name),
        );
    }
    return items;
}

function viewKey() {
    return `${search.value.trim().toLowerCase()}\u0000${filterMode}`;
}

function rememberViewPosition() {
    const browser = document.querySelector(".template-browser");
    if (!browser) return;
    const position = browser.scrollHeight > browser.clientHeight ? browser.scrollTop : window.scrollY;
    pageScrollPositions.set(`${viewKey()}\u0000${currentPage}`, position);
}

function restoreViewPosition() {
    const browser = document.querySelector(".template-browser");
    if (!browser) return;
    const position = pageScrollPositions.get(`${viewKey()}\u0000${currentPage}`);
    if (browser.scrollHeight > browser.clientHeight) browser.scrollTop = position || 0;
    else window.scrollTo({ top: position || 0, behavior: "auto" });
}

function buildDiscordPreview(item, compact = false) {
    const data = item.discordPreview || {};
    const shell = node("div", "preview-shell");
    const preview = node(
        "div",
        `discord-profile-preview template-discord-preview${compact ? " compact" : ""}`,
    );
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
    image.src = "../assets/discord-opencode-art.svg";
    image.alt = "";
    art.append(image);
    const copy = node("div", "discord-card-copy");
    copy.append(node("strong", null, data.appName || "OpenCode"));
    copy.append(node("span", "discord-preview-details", data.details || "OpenCode session"));
    copy.append(node("span", "discord-preview-state", data.state || "Working"));
    const time = node("span", "discord-card-time");
    const gamepad = node("img", "gamepad");
    gamepad.src = "../assets/discord-gamepad.svg";
    gamepad.alt = "";
    time.append(gamepad, ` ${data.elapsed || "5:12"}`);
    copy.append(time);
    content.append(art, copy);
    card.append(top, content);
    preview.append(tabs, label, card);
    shell.append(preview);
    return shell;
}

function fitPreviewShell(shell) {
    if (!shell) return;
    const preview = shell.querySelector(".discord-profile-preview");
    if (!preview) return;
    const width = shell.clientWidth;
    if (!width) return;
    preview.style.width = `${PREVIEW_WIDTH}px`;
    preview.style.transform = "none";
    const previewHeight = preview.scrollHeight || 258;
    const scale = Math.min(1, width / PREVIEW_WIDTH);
    preview.style.transformOrigin = "top left";
    preview.style.transform = `scale(${scale})`;
    shell.style.height = `${previewHeight * scale}px`;
}

function livePreviewShell(shell, data) {
    const preview = shell?.querySelector?.(".discord-profile-preview") || shell;
    window.ORP?.livePreview?.(preview, data);
}

function authorLine(item, className) {
    const line = node("p", className || "tpl-by");
    line.append("by ");
    const link = node("a", null, item.author.name);
    link.href = `https://github.com/${item.author.github}`;
    link.target = "_blank";
    link.rel = "noreferrer";
    line.append(link);
    const origin = ["human", "hybrid"].includes(item.origin) ? item.origin : "ai";
    const badge = node("span", `origin-badge origin-${origin}`);
    badge.textContent = ORIGIN_LABELS[origin].label;
    badge.dataset.tooltip = ORIGIN_LABELS[origin].tooltip;
    line.append(badge);
    if (item.contributors?.length) {
        line.append(`, with ${item.contributors.map((person) => person.name).join(", ")}`);
    }
    return line;
}

function iconButton(icon, label, pressed, onToggle) {
    const button = node("button", "icon-action");
    button.type = "button";
    button.setAttribute("aria-pressed", String(pressed));
    button.setAttribute("aria-label", label);
    button.dataset.tooltip = label;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", ICON_PATHS[icon]);
    svg.append(path);
    button.append(svg);
    button.addEventListener("click", onToggle);
    return button;
}

function toggleSaved(item) {
    if (saved.has(item.id)) saved.delete(item.id);
    else {
        saved.add(item.id);
        hidden.delete(item.id);
    }
    writeSet(STORAGE_SAVED, saved);
    writeSet(STORAGE_HIDDEN, hidden);
    if (filterMode === "saved" && saved.size === 0) filterMode = "";
    render();
}

function toggleHidden(item) {
    if (hidden.has(item.id)) hidden.delete(item.id);
    else {
        hidden.add(item.id);
        saved.delete(item.id);
        compare.delete(item.id);
    }
    writeSet(STORAGE_SAVED, saved);
    writeSet(STORAGE_HIDDEN, hidden);
    if (filterMode === "hidden" && hidden.size === 0) filterMode = "";
    render();
}

function toggleCompare(item) {
    if (compare.has(item.id)) compare.delete(item.id);
    else if (compare.size < COMPARE_LIMIT) compare.add(item.id);
    render();
}

function detailActionButton(label, className, onClick) {
    const button = node("button", className || "button", label);
    button.type = "button";
    button.addEventListener("click", onClick);
    return button;
}

function replacementExamples(item) {
    return Array.isArray(item.replacementExamples) ? item.replacementExamples : [];
}

function appendReplacementExamples(parent, item) {
    const examples = replacementExamples(item);
    if (examples.length === 0) return;

    const section = node("section", "replacement-examples");
    section.append(node("h3", null, "Replacement preview"));
    section.append(node("p", "replacement-help", "The preview uses the first matching sample. Other rules activate when their live value matches."));
    const list = node("ul", "replacement-list");
    for (const rule of item.replacements || []) {
        for (const variable of rule.vars || []) {
            const example = examples.find(
                (entry) => entry.variable === variable && entry.from === rule.from && entry.to === rule.to,
            );
            const itemRow = node("li", "replacement-row");
            itemRow.append(
                node("code", "replacement-var", `{${variable}}`),
                node("code", null, example?.before || rule.from),
                node("span", "replacement-arrow", "→"),
                node("code", null, example?.after || rule.to),
                node("span", "replacement-status", example ? "sample" : "when matched"),
            );
            list.append(itemRow);
        }
    }
    section.append(list);
    parent.append(section);
}

function replacementLabel(item) {
    const example = replacementExamples(item)[0];
    if (example) return `{${example.variable}}: ${example.before} → ${example.after}`;
    const rule = item.replacements?.[0];
    const variable = rule?.vars?.[0] || "value";
    return `{${variable}}: ${rule?.from || "match"} → ${rule?.to || "replace"} when matched`;
}

function showDetail(item) {
    const changed = selectedDetailId !== item.id;
    selectedDetailId = item.id;
    detail.hidden = false;
    workspaceBody.classList.add("has-detail");
    detailTitle.textContent = item.name;
    if (changed) {
        detail.scrollTop = 0;
        detail.classList.remove("is-scrolled");
    }
    updateHash(item.id);
    window.ORP?.cleanupLivePreviews?.(detail);
    detailContent.replaceChildren();

    const previewWrap = node("div", "template-detail-preview");
    const previewShell = buildDiscordPreview(item);
    previewWrap.append(previewShell);
    detailContent.append(previewWrap);
    livePreviewShell(previewShell, item.discordPreview);
    syncListSelection();
    requestAnimationFrame(() => {
        fitPreviewShell(previewShell);
        updatePreviewShells(list);
    });

    const title = node("p", "tpl-title");
    title.append(node("span", null, item.name), node("span", "tpl-version", `v${item.version}`));
    detailContent.append(title, authorLine(item), node("p", "tpl-desc", item.description));

    if (item.replaceCount > 0) {
        const note = node("p", "tpl-replacements");
        note.append(`replacement · ${replacementLabel(item)}`);
        detailContent.append(note);
    }
    appendReplacementExamples(detailContent, item);

    const actions = node("div", "template-detail-actions");
    const copy = detailActionButton("Copy JSON", "button action-button", async () => {
        try {
            await navigator.clipboard.writeText(JSON.stringify(item.copyPayload || { presence: item.template.presence }, null, 4));
            copy.textContent = "Copied";
            copy.classList.add("is-copied");
        } catch {
            copy.textContent = "Copy failed";
            copy.classList.remove("is-copied");
        }
    });
    copy.setAttribute("aria-label", "Copy the paste-ready config JSON for discord-config.json");
    copy.dataset.tooltip = "Copy the presence and replacement settings for discord-config.json";

    const download = node("a", "button action-button", "Download full template");
    download.href = item.downloadUrl;
    download.target = "_blank";
    download.rel = "noreferrer";
    download.setAttribute("aria-label", "Download the complete catalog template file");
    download.dataset.tooltip = "Open the complete catalog template file, including metadata";
    actions.append(copy, download);
    detailContent.append(actions);

    const actionHelp = node("p", "template-action-help");
    actionHelp.append("Copy JSON is the paste-ready config payload for ");
    actionHelp.append(node("code", null, "~/.config/opencode/discord-config.json"));
    actionHelp.append(". Download full template is the catalog file with metadata, for saving or contributing.");
    detailContent.append(actionHelp);

    const source = node("section", "template-detail-code");
    source.append(node("h3", null, "Config JSON"));
    const sourceHelp = node(
        "p",
        "template-source-help",
        "This is exactly what Copy JSON copies. It contains only the presence fields and any replacement rules, not catalog metadata.",
    );
    source.append(sourceHelp);
    const pre = node("pre", "json-code");
    pre.innerHTML = highlightJson(item.copyPayload || { presence: item.template.presence });
    source.append(pre);
    const openJson = detailActionButton("Open full Config JSON", "button json-open-button", () => openJsonDialog(item));
    openJson.setAttribute("aria-label", `Open full Config JSON for ${item.name}`);
    source.append(openJson);
    detailContent.append(source);
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function highlightJson(value) {
    const json = JSON.stringify(value, null, 4);
    return escapeHtml(json).replace(
        /(&quot;.*?&quot;)(?=\s*:)|(&quot;.*?&quot;)|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b/g,
        (match, key, string, number, literal) => {
            if (key) return `<span class="json-key">${key}</span>`;
            if (string) return `<span class="json-string">${string}</span>`;
            if (number) return `<span class="json-number">${number}</span>`;
            if (literal) return `<span class="json-literal">${literal}</span>`;
            return match;
        },
    );
}

let jsonDialogPayload = "";

function openJsonDialog(item) {
    if (!jsonDialog || !jsonDialogCode) return;
    jsonDialogPayload = JSON.stringify(item.copyPayload || { presence: item.template.presence }, null, 4);
    jsonDialogCode.innerHTML = highlightJson(item.copyPayload || { presence: item.template.presence });
    document.querySelector("#json-dialog-title").textContent = `${item.name} config`;
    jsonDialog.showModal();
}

async function copyJsonPayload(button, payload) {
    try {
        await navigator.clipboard.writeText(payload);
        button.textContent = "Copied";
        button.classList.add("is-copied");
    } catch {
        button.textContent = "Copy failed";
        button.classList.remove("is-copied");
    }
}

function closeDetail() {
    selectedDetailId = null;
    window.ORP?.cleanupLivePreviews?.(detail);
    detailContent.replaceChildren();
    detail.hidden = true;
    detail.classList.remove("is-scrolled");
    workspaceBody.classList.remove("has-detail");
    updateHash(null);
    syncListSelection();
    requestAnimationFrame(() => updatePreviewShells(list));
}

function syncListSelection() {
    for (const card of list.querySelectorAll(".tpl-item")) {
        const active = card.dataset.id === selectedDetailId;
        card.classList.toggle("is-selected", active);
        const button = card.querySelector(".compact-button");
        if (!button) continue;
        const name = card.querySelector(".tpl-title > span:first-child")?.textContent || card.dataset.id;
        button.textContent = active ? "Hide template detail" : "Show template detail";
        button.setAttribute("aria-label", active ? `Hide detail for ${name}` : `Show template detail for ${name}`);
        button.setAttribute("aria-pressed", String(active));
        button.classList.toggle("is-active", active);
    }
}

// Shrink the detail header once the panel is clearly scrolled, so the close
// button stays reachable without eating the preview area. Use separate enter
// and exit thresholds. A single threshold sits inside the header's own layout
// transition and can make the class toggle back and forth while the user is
// near that point.
const DETAIL_HEADER_COMPACT_AT = 48;
const DETAIL_HEADER_EXPANDED_AT = 4;

function syncDetailHeader() {
    if (!detail || detail.hidden) return;
    const compact = detail.classList.contains("is-scrolled");
    if (!compact && detail.scrollTop >= DETAIL_HEADER_COMPACT_AT) {
        detail.classList.add("is-scrolled");
    } else if (compact && detail.scrollTop <= DETAIL_HEADER_EXPANDED_AT) {
        detail.classList.remove("is-scrolled");
    }
}

detail?.addEventListener("scroll", syncDetailHeader, { passive: true });

function buildRow(item) {
    const row = node("li", "tpl-item");
    row.dataset.id = item.id;
    if (saved.has(item.id)) row.classList.add("is-saved");
    if (compare.has(item.id)) row.classList.add("is-compared");
    if (selectedDetailId === item.id) row.classList.add("is-selected");

    row.append(buildDiscordPreview(item, true));

    const body = node("div", "tpl-body");
    const title = node("p", "tpl-title");
    title.append(node("span", null, item.name), node("span", "tpl-version", `v${item.version}`));
    body.append(title, authorLine(item));
    row.append(body);

    const controls = node("div", "tpl-card-controls");
    const inspectButton = detailActionButton(
        selectedDetailId === item.id ? "Hide template detail" : "Show template detail",
        "button compact-button",
        // Read the current state at click time. Capturing it while building
        // the row would make the button always open, never close.
        () => (selectedDetailId === item.id ? closeDetail() : showDetail(item)),
    );
    inspectButton.setAttribute(
        "aria-label",
        selectedDetailId === item.id ? `Hide detail for ${item.name}` : `Show template detail for ${item.name}`,
    );
    inspectButton.setAttribute("aria-pressed", String(selectedDetailId === item.id));
    if (selectedDetailId === item.id) inspectButton.classList.add("is-active");
    controls.append(inspectButton);

    const marks = node("div", "tpl-marks");
    marks.append(
        iconButton("pin", saved.has(item.id) ? "Unpin template" : "Pin template", saved.has(item.id), () => toggleSaved(item)),
        iconButton("hide", hidden.has(item.id) ? "Unhide template" : "Hide template", hidden.has(item.id), () => toggleHidden(item)),
    );
    const compareButton = iconButton(
        "compare",
        compare.has(item.id) ? "Remove from compare" : "Compare template",
        compare.has(item.id),
        () => toggleCompare(item),
    );
    compareButton.disabled = !compare.has(item.id) && compare.size >= COMPARE_LIMIT;
    marks.append(compareButton);
    controls.append(marks);
    row.append(controls);

    return row;
}

function updatePreviewShells(root = document) {
    root.querySelectorAll?.(".preview-shell").forEach(fitPreviewShell);
}

function schedulePreviewFit(root = document) {
    window.cancelAnimationFrame(fitFrame);
    fitFrame = window.requestAnimationFrame(() => updatePreviewShells(root));
}

function pageEntries(totalPages) {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
    const wanted = new Set(
        [1, totalPages, currentPage, currentPage - 1, currentPage + 1].filter(
            (page) => page >= 1 && page <= totalPages,
        ),
    );
    const sorted = [...wanted].sort((a, b) => a - b);
    const entries = [];
    for (let index = 0; index < sorted.length; index += 1) {
        if (index > 0 && sorted[index] - sorted[index - 1] > 1) entries.push("gap");
        entries.push(sorted[index]);
    }
    return entries;
}

function renderPagination(totalPages) {
    pagination.replaceChildren();
    if (totalPages <= 1) {
        pagination.hidden = true;
        return;
    }
    pagination.hidden = false;

    const previous = node("button", "page-button", "Previous");
    previous.type = "button";
    previous.disabled = currentPage === 1;
    previous.addEventListener("click", () => goToPage(currentPage - 1));
    pagination.append(previous);

    for (const entry of pageEntries(totalPages)) {
        if (entry === "gap") {
            pagination.append(node("span", "page-gap", "…"));
            continue;
        }
        const button = node("button", "page-button", String(entry));
        button.type = "button";
        if (entry === currentPage) button.setAttribute("aria-current", "page");
        else button.addEventListener("click", () => goToPage(entry));
        pagination.append(button);
    }

    const next = node("button", "page-button", "Next");
    next.type = "button";
    next.disabled = currentPage === totalPages;
    next.addEventListener("click", () => goToPage(currentPage + 1));
    pagination.append(next);
}

function goToPage(page) {
    if (page === currentPage) return;
    rememberViewPosition();
    currentPage = page;
    render();
    restoreViewPosition();
}

function syncFilterField() {
    const used = saved.size > 0 || hidden.size > 0;
    filterField.hidden = !used;
    if (!used) {
        filterMode = "";
        return;
    }
    const options = [{ value: "", label: `All visible (${templates.length - hidden.size})` }];
    if (saved.size > 0) options.push({ value: "saved", label: `Saved (${saved.size})` });
    if (hidden.size > 0) options.push({ value: "hidden", label: `Hidden (${hidden.size})` });
    if (!options.some((option) => option.value === filterMode)) filterMode = "";

    filterSelect.replaceChildren();
    for (const option of options) {
        const item = node("option", null, option.label);
        item.value = option.value;
        if (option.value === filterMode) item.selected = true;
        filterSelect.append(item);
    }
}

function updateCompareBar() {
    compareBar.hidden = compare.size === 0;
    if (compare.size === 0) return;
    compareSummary.textContent =
        compare.size === COMPARE_LIMIT
            ? `${COMPARE_LIMIT} templates selected`
            : `${compare.size} selected, pick one more`;
    compareOpen.disabled = compare.size !== COMPARE_LIMIT;
}

function render() {
    window.ORP?.cleanupLivePreviews?.(list);
    syncFilterField();

    const selectedDetail = selectedDetailId ? templates.find((item) => item.id === selectedDetailId) : null;
    if (!selectedDetail) closeDetail();

    const visible = visibleTemplates();
    const size = pageSize();
    const totalPages = Math.max(1, Math.ceil(visible.length / size));
    if (currentPage > totalPages) currentPage = totalPages;

    status.textContent = `${visible.length} of ${templates.length} template${templates.length === 1 ? "" : "s"}`;
    list.replaceChildren();

    if (visible.length === 0) {
        const message =
            filterMode === "hidden"
                ? "No hidden templates."
                : filterMode === "saved"
                  ? "No saved templates yet."
                  : "Nothing matches that search.";
        list.append(node("li", "tpl-empty", message));
        renderPagination(0);
        updateCompareBar();
        return;
    }

    const start = (currentPage - 1) * size;
    const pageItems = visible.slice(start, start + size);
    const animate = !hasRendered;
    const rows = [];
    for (const item of pageItems) {
        const row = buildRow(item);
        if (animate) row.classList.add("reveal");
        rows.push(row);
        list.append(row);
        const previewShell = row.querySelector(".preview-shell");
        livePreviewShell(previewShell, item.discordPreview);
        requestAnimationFrame(() => fitPreviewShell(previewShell));
    }
    if (animate) window.ORP?.reveal?.(rows);

    renderPagination(totalPages);
    updateCompareBar();
    if (selectedDetail) showDetail(selectedDetail);
    schedulePreviewFit(list);
    restoreViewPosition();
    hasRendered = true;
}

function openCompare() {
    if (compare.size !== COMPARE_LIMIT) return;
    const items = [...compare]
        .map((id) => templates.find((item) => item.id === id))
        .filter(Boolean);
    if (items.length !== COMPARE_LIMIT) return;

    compareGrid.replaceChildren();
    for (const item of items) {
        const card = node("article", "compare-card");
        const heading = node("h3", null, item.name);
        const previewShell = buildDiscordPreview(item);
        const meta = node("p", "compare-meta");
        meta.textContent =
            item.replaceCount > 0
                ? `${item.replaceCount} replacement rule${item.replaceCount === 1 ? "" : "s"} · v${item.version}`
                : `drop-in · v${item.version}`;
        card.append(heading, authorLine(item), previewShell, meta);
        compareGrid.append(card);
        livePreviewShell(previewShell, item.discordPreview);
        requestAnimationFrame(() => fitPreviewShell(previewShell));
    }
    compareDialog.showModal();
}

function clearCompare() {
    compare.clear();
    render();
}

async function loadCatalog() {
    try {
        const response = await fetch("../generated/catalog.json");
        if (!response.ok) throw new Error("catalog unavailable");
        const data = await response.json();
        templates = Array.isArray(data.templates) ? data.templates : [];
        pruneMarks();
        if (railVersion && data.projectVersion) railVersion.textContent = `v${data.projectVersion}`;

        lastPageSize = pageSize();
        list.setAttribute("aria-busy", "false");
        render();
        openFromHash();
    } catch {
        status.textContent = "The catalog could not be loaded.";
        list.replaceChildren(node("li", "tpl-empty", "Try reloading the page."));
        list.setAttribute("aria-busy", "false");
        pagination.hidden = true;
    }
}

// Deep link support: /templates/#session-signature opens that template's
// detail pane. The overview page links to templates this way.
function openFromHash() {
    const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    if (!id) return;
    const item = templates.find((entry) => entry.id === id);
    if (!item) return;
    const index = visibleTemplates().findIndex((entry) => entry.id === id);
    if (index < 0) return;
    const size = pageSize();
    const targetPage = Math.floor(index / size) + 1;
    if (targetPage !== currentPage) {
        currentPage = targetPage;
        render();
    }
    showDetail(item);
    // Wait for the row to exist and the preview to be fitted before the
    // scroll runs, otherwise the target position is measured too early.
    requestAnimationFrame(() => requestAnimationFrame(() => scrollToCard(item.id)));
}

window.addEventListener("hashchange", openFromHash);

// Keep the URL in sync with the open template so a reload restores the same
// view.
function updateHash(id) {
    const next = id ? `#${id}` : "";
    if (window.location.hash === next) return;
    if (id) {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${next}`);
        return;
    }
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
}

// Scroll the requested card into view with a smooth animation, so a deep
// link lands on the template it names instead of the top of the page.
function scrollToCard(id) {
    const card = list.querySelector(`.tpl-item[data-id="${CSS.escape(id)}"]`);
    if (!card) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = reduce ? "auto" : "smooth";

    // The catalog list scrolls inside its own container, but that container
    // is only scrollable on wide screens. Scroll whichever one actually
    // moves, otherwise the page scroll is the fallback.
    const scroller = list.scrollHeight > list.clientHeight + 4 ? list : null;
    if (scroller) {
        const top = card.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 16;
        scroller.scrollTo({ top, behavior });
        return;
    }
    const top = card.getBoundingClientRect().top + window.scrollY - 24;
    window.scrollTo({ top, behavior });
}

search.addEventListener("input", () => {
    rememberViewPosition();
    currentPage = 1;
    render();
});

filterSelect.addEventListener("change", () => {
    rememberViewPosition();
    filterMode = filterSelect.value;
    currentPage = 1;
    render();
});

compareOpen.addEventListener("click", openCompare);
compareClear.addEventListener("click", clearCompare);
detailClose.addEventListener("click", closeDetail);
jsonDialogClose?.addEventListener("click", () => jsonDialog.close());
jsonDialogCopy?.addEventListener("click", () => copyJsonPayload(jsonDialogCopy, jsonDialogPayload));

jsonDialog?.addEventListener("click", (event) => {
    if (event.target === jsonDialog) jsonDialog.close();
});

copyInstructionsButton?.addEventListener("click", async () => {
    const source = document.querySelector("#ai-contribution-instructions");
    if (!source) return;
    const original = copyInstructionsButton.textContent;
    try {
        await navigator.clipboard.writeText(source.textContent.trim());
        copyInstructionsButton.textContent = "Copied";
        copyInstructionsButton.classList.add("is-copied");
    } catch {
        copyInstructionsButton.textContent = "Copy failed";
        copyInstructionsButton.classList.remove("is-copied");
    }
    setTimeout(() => {
        copyInstructionsButton.textContent = original;
        copyInstructionsButton.classList.remove("is-copied");
    }, 1800);
});

compareDialog.addEventListener("close", () => {
    window.ORP?.cleanupLivePreviews?.(compareDialog);
    compareGrid.replaceChildren();
});

compareDialog.addEventListener("click", (event) => {
    if (event.target === compareDialog) compareDialog.close();
});

let resizeTimer = null;
window.addEventListener("resize", () => {
    schedulePreviewFit(document);
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        const size = pageSize();
        if (size === lastPageSize) return;
        lastPageSize = size;
        render();
    }, 160);
});

loadCatalog();
