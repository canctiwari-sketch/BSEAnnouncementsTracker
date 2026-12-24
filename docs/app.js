let allAnnouncements = [];
let currentFiltered = [];
let currentSort = { col: "date", dir: "desc" };
let searchTimeout = null;
let currentPage = 1;
const PAGE_SIZE = 50;

// ─── Watchlist ───────────────────────────────────────────────────────────────
let watchlist = {};
const WL_KEY = "twc_watchlist";
window._pageItems = [];

// High-priority categories
const STARRED_CATEGORIES = new Set([
    "Open Offer", "Warrants", "Buyback", "Delisting", "Business Expansion",
]);
const STARRED_RE = /open.?offer|warrants?|buybacks?|buy.?backs?|delisting|delist|capex|capital expenditure|expansion/i;

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("searchBox").addEventListener("input", () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(applyFilter, 300);
    });
    document.getElementById("insiderSearch").addEventListener("input", () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(applyInsiderFilter, 300);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") { closeWatchlist(); hideLookupSuggest(); }
    });
    loadWatchlist();
    restoreFilters();
    setDefaultAnnDates();
    initMobileFilterToggles();
    fetchData();
});

async function fetchData() {
    setStatus("Loading announcements...", "loading");
    try {
        const repo = "canctiwari-sketch/BSEAnnouncementsTracker";
        const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/data/announcements.json?${Date.now()}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        allAnnouncements = data.announcements || [];

        const updated = data.last_updated
            ? new Date(data.last_updated + "Z")
            : null;
        const updatedStr = updated ? updated.toLocaleString("en-IN") : "unknown";
        setStatus(`${allAnnouncements.length} announcements \u2014 Last updated: ${updatedStr}`);

        // Show "X minutes ago" refresh indicator
        if (updated) {
            updateRefreshInfo(updated);
            setInterval(() => updateRefreshInfo(updated), 60000);
        }

        populateCategoryFilter();
        applyFilter();
    } catch (e) {
        setStatus(`Error loading data: ${e.message}`, "error");
    }
}

function updateRefreshInfo(updatedDate) {
    const mins = Math.floor((Date.now() - updatedDate.getTime()) / 60000);
    const el = document.getElementById("refreshInfo");
    if (mins < 1) {
        el.textContent = "Updated just now";
    } else if (mins < 60) {
        el.textContent = `Updated ${mins}m ago`;
    } else {
        el.textContent = `Updated ${Math.floor(mins / 60)}h ${mins % 60}m ago`;
    }
    el.innerHTML += ' <a href="#" onclick="location.reload();return false" class="refresh-link">Refresh</a>';
}

function setStatus(msg, type = "") {
    const el = document.getElementById("status");
    el.textContent = msg;
    el.className = "status " + type;
}

function isStarred(a) {
    if (a.starred) return true;
    if (STARRED_CATEGORIES.has(a.category || "")) return true;
    const text = (a.subject || "") + " " + (a.ai_summary || "");
    if (STARRED_RE.test(text)) return true;
    return false;
}

function populateCategoryFilter() {
    const dropdown = document.getElementById("categoryDropdown");
    // Count announcements per category
    const catCounts = {};
    allAnnouncements.forEach(a => {
        const cat = a.category || "";
        if (cat) catCounts[cat] = (catCounts[cat] || 0) + 1;
    });
    const categories = Object.keys(catCounts).sort();
    dropdown.innerHTML = "";
    categories.forEach(cat => {
        const label = document.createElement("label");
        label.className = "check-item";
        label.innerHTML = `<input type="checkbox" value="${escapeAttr(cat)}" checked onchange="onCategoryChange()"> ${escapeHtml(cat)} <span class="cat-count">(${catCounts[cat]})</span>`;
        dropdown.appendChild(label);
    });
    updateMultiSelectText("categoryFilter", "categoryDropdown");
}

function onCategoryChange() {
    updateMultiSelectText("categoryFilter", "categoryDropdown");
    applyFilter();
}


function updateMultiSelectText(selectId, dropdownId) {
    const allChecks = document.querySelectorAll(`#${dropdownId} input`);
    const checks = document.querySelectorAll(`#${dropdownId} input:checked`);
    const text = document.querySelector(`#${selectId} .multi-select-text`);
    if (checks.length === 0 || checks.length === allChecks.length) {
        text.textContent = "All";
    } else if (checks.length <= 3) {
        text.textContent = [...checks].map(c => c.value).join(", ");
    } else {
        text.textContent = `${checks.length} selected`;
    }
}

function getSelectedValues(selectId) {
    const checks = document.querySelectorAll(`#${selectId} .check-item input:checked`);
    return [...checks].map(c => c.value);
}

function getMcapClass(value) {
    if (!value) return "na";
    const cr = value / 1e7;
    if (cr >= 20000) return "large-cap";
    if (cr >= 5000) return "mid-cap";
    return "small-cap";
}

function screenerLink(name) {
    const q = encodeURIComponent(name + " screener.in");
    return `https://www.google.com/search?q=${q}`;
}

// ─── Sorting ────────────────────────────────────────────────────────────────
function sortBy(col) {
    if (currentSort.col === col) {
        currentSort.dir = currentSort.dir === "asc" ? "desc" : "asc";
    } else {
        currentSort.col = col;
        currentSort.dir = col === "date" ? "desc" : "asc";
    }
    // Update arrow indicators
    document.querySelectorAll(".sort-arrow").forEach(el => {
        el.textContent = el.dataset.col === col
            ? (currentSort.dir === "asc" ? "\u25B2" : "\u25BC")
            : "";
    });
    applySort();
    currentPage = 1;
    renderPage();
}

function applySort() {
    const { col, dir } = currentSort;
    currentFiltered.sort((a, b) => {
        let va, vb;
        if (col === "date") {
            va = parseAnnDate(a.date);
            vb = parseAnnDate(b.date);
        } else if (col === "market_cap") {
            va = a.market_cap || 0;
            vb = b.market_cap || 0;
        } else if (col === "company") {
            va = (a.company || "").toLowerCase();
            vb = (b.company || "").toLowerCase();
            return dir === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        return dir === "asc" ? va - vb : vb - va;
    });
}

// ─── Filters ────────────────────────────────────────────────────────────────
function applyFilter() {
    const query = document.getElementById("searchBox").value.toLowerCase().trim();
    const catFilters = getSelectedValues("categoryFilter");
    const starOnly = document.getElementById("starFilter").checked;
    const dateFrom = document.getElementById("dateFrom").value;
    const dateTo = document.getElementById("dateTo").value;
    const mcapMinVal = document.getElementById("mcapMin").value;
    const mcapMaxVal = document.getElementById("mcapMax").value;
    const mcapMin = mcapMinVal ? parseFloat(mcapMinVal) * 1e7 : null;  // Convert Cr to raw
    const mcapMax = mcapMaxVal ? parseFloat(mcapMaxVal) * 1e7 : null;
    const includeNA = document.getElementById("includeNA").checked;

    let filtered = allAnnouncements;

    if (starOnly) {
        filtered = filtered.filter(a => isStarred(a));
    }

    if (dateFrom || dateTo) {
        const fromTs = dateFrom ? new Date(dateFrom + "T00:00:00").getTime() : 0;
        const toTs = dateTo ? new Date(dateTo + "T23:59:59").getTime() : Infinity;
        filtered = filtered.filter(a => {
            const ts = parseAnnDate(a.date);
            return ts >= fromTs && ts <= toTs;
        });
    }

    const allCatChecks = document.querySelectorAll("#categoryDropdown input").length;
    if (catFilters.length > 0 && catFilters.length < allCatChecks) {
        filtered = filtered.filter(a => catFilters.includes(a.category || ""));
    }

    // Market cap filter — exclude N/A unless checkbox is checked.
    // SME companies have no mcap ("N/A SME") but are always shown.
    filtered = filtered.filter(a => {
        const val = a.market_cap;
        if (!val) return a.sme || includeNA;  // SME always shown
        if (mcapMin !== null && val < mcapMin) return false;
        if (mcapMax !== null && val > mcapMax) return false;
        return true;
    });

    if (query) {
        filtered = filtered.filter(a => {
            const text = `${a.company} ${a.symbol} ${a.subject} ${a.detail} ${a.category} ${a.ai_summary || ""}`.toLowerCase();
            return text.includes(query);
        });
    }

    currentFiltered = filtered;
    applySort();
    currentPage = 1;

    // Update count
    const total = allAnnouncements.length;
    const shown = filtered.length;
    const statusEl = document.getElementById("status");
    const base = statusEl.textContent.split(" | Showing")[0];
    statusEl.textContent = shown < total ? `${base} | Showing ${shown} of ${total}` : base;

    renderPage();
    saveFilters();
    updateAnnFilterSummary();
}

function clearAllFilters() {
    document.getElementById("searchBox").value = "";
    document.getElementById("starFilter").checked = false;
    document.getElementById("dateFrom").value = "";
    document.getElementById("dateTo").value = "";
    document.getElementById("mcapMin").value = "";
    document.getElementById("mcapMax").value = "";
    document.getElementById("includeNA").checked = false;
    document.querySelectorAll("#categoryDropdown input").forEach(c => c.checked = true);
    updateMultiSelectText("categoryFilter", "categoryDropdown");
    localStorage.removeItem("twc_filters");
    applyFilter();
}

// ─── localStorage persistence ───────────────────────────────────────────────
// Dates are deliberately NOT persisted: every page load opens on the
// previous trading day's announcements (see setDefaultAnnDates).
// Every visit opens on the same fixed view — yesterday, Max MCap 20,000, not
// starred-only, empty search — whatever was changed last time. Search and
// Starred Only are deliberately NOT remembered: a leftover search silently
// emptied the list (and on a phone the collapsed filter panel hides the box).
// Only Min MCap and Include N/A are still carried over between visits.
const DEFAULT_MCAP_MAX = "20000";

function saveFilters() {
    const state = {
        mcapMin: document.getElementById("mcapMin").value,
        includeNA: document.getElementById("includeNA").checked,
    };
    try { localStorage.setItem("twc_filters", JSON.stringify(state)); } catch {}
}

function restoreFilters() {
    document.getElementById("mcapMax").value = DEFAULT_MCAP_MAX;
    try {
        const raw = localStorage.getItem("twc_filters");
        if (!raw) return;
        const state = JSON.parse(raw);
        if (state.mcapMin) document.getElementById("mcapMin").value = state.mcapMin;
        if (state.includeNA) document.getElementById("includeNA").checked = true;
    } catch {}
}

// ─── Default date window: yesterday ─────────────────────────────────────────
// Opens on exactly yesterday (From = To = yesterday), every day of the week —
// no stretching back over weekends; the user asked for yesterday only. Uses
// device-local dates (IST on the user's phone), matching how applyFilter
// parses the inputs — never toISOString(), which is UTC and would land on the
// wrong day before 05:30 IST.
function _ymdLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function setDefaultAnnDates() {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    document.getElementById("dateFrom").value = _ymdLocal(y);
    document.getElementById("dateTo").value = _ymdLocal(y);
}

// ─── Mobile: collapsible filter panels (Announcements + Insider only) ───────
// On a phone the full filter set is a screen of controls before the first
// row. It collapses behind a toggle that shows the active date window, so the
// data is the first thing on screen. The toggle is display:none on desktop,
// where the controls render exactly as before.
function initMobileFilterToggles() {
    ["annTab", "insiderTab", "disclosureTab"].forEach(tabId => {
        const controls = document.querySelector(`#${tabId} > .controls`);
        if (!controls || controls.previousElementSibling?.classList.contains("m-filter-toggle")) return;
        controls.classList.add("m-collapsed");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "m-filter-toggle";
        btn.id = `${tabId}FilterToggle`;
        btn.setAttribute("aria-expanded", "false");
        btn.innerHTML = '<span class="m-ft-label">Filters</span><span class="m-ft-summary"></span><span class="m-ft-caret">▾</span>';
        btn.addEventListener("click", () => {
            const open = controls.classList.toggle("m-collapsed") === false;
            btn.setAttribute("aria-expanded", String(open));
            btn.querySelector(".m-ft-caret").textContent = open ? "▴" : "▾";
        });
        controls.parentNode.insertBefore(btn, controls);
    });
    updateAnnFilterSummary();
}

function _fmtShortDate(ymd) {
    if (!ymd) return "";
    const d = new Date(ymd + "T00:00:00");
    return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

function updateAnnFilterSummary() {
    const el = document.querySelector("#annTabFilterToggle .m-ft-summary");
    if (!el) return;
    const from = document.getElementById("dateFrom").value;
    const to = document.getElementById("dateTo").value;
    let dates;
    if (!from && !to) dates = "All dates";
    else if (from === to) dates = _fmtShortDate(from);
    else dates = `${from ? _fmtShortDate(from) : "…"} – ${to ? _fmtShortDate(to) : "…"}`;
    let extra = 0;
    if (document.getElementById("starFilter").checked) extra++;
    if (document.getElementById("searchBox").value.trim()) extra++;
    if (document.getElementById("mcapMin").value || document.getElementById("mcapMax").value) extra++;
    if (document.getElementById("includeNA").checked) extra++;
    const cats = document.querySelectorAll("#categoryDropdown input");
    if (cats.length && [...cats].some(c => !c.checked)) extra++;
    el.textContent = dates + (extra ? ` · +${extra} filter${extra > 1 ? "s" : ""}` : "");
}

// ─── Export Excel ────────────────────────────────────────────────────────────
function exportXLSX() {
    if (!currentFiltered.length) return;
    const headers = ["Company", "Symbol", "Exchange", "Market Cap", "Category", "Subject", "AI Summary", "Date", "PDF"];
    const data = currentFiltered.map(a => ({
        "Company": a.company || "",
        "Symbol": a.symbol || "",
        "Exchange": a.exchange || "",
        "Market Cap": a.market_cap_fmt || "N/A",
        "Category": a.category || "",
        "Subject": a.subject || "",
        "AI Summary": a.ai_summary || "",
        "Date": a.date || "",
        "PDF": a.attachment || "",
    }));
    const ws = XLSX.utils.json_to_sheet(data, { header: headers });
    // Set column widths
    ws["!cols"] = [
        { wch: 25 },  // Company
        { wch: 12 },  // Symbol
        { wch: 8 },   // Exchange
        { wch: 14 },  // Market Cap
        { wch: 18 },  // Category
        { wch: 50 },  // Subject
        { wch: 80 },  // AI Summary — wide enough to read
        { wch: 20 },  // Date
        { wch: 40 },  // PDF
    ];
    // Enable text wrapping on AI Summary and Subject columns
    const range = XLSX.utils.decode_range(ws["!ref"]);
    for (let r = range.s.r; r <= range.e.r; r++) {
        for (const c of [5, 6]) { // Subject=5, AI Summary=6
            const addr = XLSX.utils.encode_cell({ r, c });
            if (ws[addr]) {
                ws[addr].s = { alignment: { wrapText: true, vertical: "top" } };
            }
        }
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Announcements");
    XLSX.writeFile(wb, `announcements_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

// ─── Pagination & Rendering ─────────────────────────────────────────────────
function renderPage() {
    const total = currentFiltered.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;

    const start = (currentPage - 1) * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, total);
    const pageItems = currentFiltered.slice(start, end);
    window._pageItems = pageItems;

    renderTable(pageItems);
    updatePagination(totalPages, start, end, total);
}

function updatePagination(totalPages, start, end, total) {
    const el = document.getElementById("pagination");
    if (!el) return;
    if (total === 0) {
        el.style.display = "none";
        return;
    }
    el.style.display = "flex";
    document.getElementById("pageInfo").textContent = `${start + 1}–${end} of ${total}`;
    document.getElementById("prevBtn").disabled = currentPage <= 1;
    document.getElementById("firstBtn").disabled = currentPage <= 1;
    document.getElementById("nextBtn").disabled = currentPage >= totalPages;
    document.getElementById("lastBtn").disabled = currentPage >= totalPages;
    document.getElementById("pageNum").textContent = `Page ${currentPage} of ${totalPages}`;
    const jump = document.getElementById("pageJump");
    if (jump) { jump.max = totalPages; jump.placeholder = totalPages; }
}

function firstPage() {
    if (currentPage !== 1) { currentPage = 1; renderPage(); window.scrollTo({top:0, behavior:"smooth"}); }
}
function lastPage() {
    const totalPages = Math.max(1, Math.ceil(currentFiltered.length / PAGE_SIZE));
    if (currentPage !== totalPages) { currentPage = totalPages; renderPage(); window.scrollTo({top:0, behavior:"smooth"}); }
}
function goToPage(n) {
    n = parseInt(n, 10);
    const totalPages = Math.max(1, Math.ceil(currentFiltered.length / PAGE_SIZE));
    if (n >= 1 && n <= totalPages) { currentPage = n; renderPage(); window.scrollTo({top:0, behavior:"smooth"}); }
}

function prevPage() {
    if (currentPage > 1) {
        currentPage--;
        renderPage();
        window.scrollTo({ top: 0, behavior: "smooth" });
    }
}

function nextPage() {
    const totalPages = Math.ceil(currentFiltered.length / PAGE_SIZE);
    if (currentPage < totalPages) {
        currentPage++;
        renderPage();
        window.scrollTo({ top: 0, behavior: "smooth" });
    }
}

function renderTable(announcements) {
    const tbody = document.getElementById("annBody");
    if (!announcements.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:20px;color:#484f58">No announcements found.</td></tr>';
        return;
    }
    tbody.innerHTML = announcements.map((a, i) => renderRow(a, i)).join("");
}

function renderRow(a, idx) {
    const name = a.company || "Unknown";
    const symbol = a.symbol || "";
    const exchange = a.exchange || "";
    const mcapFmt = a.market_cap_fmt || "N/A";
    const mcapClass = getMcapClass(a.market_cap);
    const category = a.category || "";
    const date = formatDisplayDate(a.date || "");
    const attachment = a.attachment || "";
    const starred = isStarred(a);
    const aiSummary = a.ai_summary || "";

    const starIcon = starred ? `<span class="star-icon" title="High Priority">&#9733;</span>` : "";
    const rowClass = starred ? "starred-row" : "";
    const inWL = isInWatchlist(a);
    const wlBtn = `<button class="wl-add-btn ${inWL ? 'wl-added' : ''}" onclick="event.stopPropagation();addToWatchlistByIdx(${idx})" title="${inWL ? 'In watchlist' : 'Add to watchlist'}">${inWL ? '&#10003;' : '+'}</button>`;
    const exchangeBadge = `<span class="exchange-badge ${exchange.toLowerCase()}">${exchange}</span>`;
    const attachmentLink = attachment
        ? `<a class="attachment-link" href="${escapeAttr(attachment)}" target="_blank" rel="noopener">PDF</a>`
        : "-";
    const categoryBadge = category ? `<span class="category-badge" data-cat="${escapeAttr(category)}">${escapeHtml(category)}</span>` : "";

    const detail = a.detail || "";
    let detailHtml = "";
    if (detail) {
        const short = detail.length > 150 ? detail.slice(0, 147) + "..." : detail;
        detailHtml = `<div class="summary-text">${highlightSearch(escapeHtml(short))}</div>`;
    }

    const aiHtml = aiSummary
        ? `<span class="ai-summary">${highlightSearch(escapeHtml(aiSummary))}</span>`
        : `<span class="ai-pending">\u2014</span>`;

    return `<tr class="${rowClass}">
        <td class="company-cell">
            ${wlBtn}${starIcon}
            <a class="company-name" href="${screenerLink(name)}" target="_blank" rel="noopener">${highlightSearch(escapeHtml(name))}</a>
            <div class="scrip-code">${exchangeBadge} ${escapeHtml(symbol)}</div>
        </td>
        <td class="mcap-cell ${mcapClass}">${mcapFmt}</td>
        <td class="subject-cell">
            ${categoryBadge}
            ${detailHtml}
        </td>
        <td class="ai-cell">${aiHtml}</td>
        <td class="date-cell">${escapeHtml(date)}</td>
        <td class="pdf-cell">${attachmentLink}</td>
    </tr>`;
}

// ─── Search highlighting ────────────────────────────────────────────────────
function highlightSearch(html) {
    const query = document.getElementById("searchBox").value.trim();
    if (!query || query.length < 2) return html;
    try {
        const re = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, "gi");
        return html.replace(re, '<mark class="search-highlight">$1</mark>');
    } catch {
        return html;
    }
}

// ─── Date helpers ───────────────────────────────────────────────────────────
function parseAnnDate(dateStr) {
    if (!dateStr) return 0;
    let d = new Date(dateStr);
    if (!isNaN(d)) return d.getTime();
    const m = dateStr.match(/(\d{1,2})-(\w{3})-(\d{4})\s*(\d{2}:\d{2}:\d{2})?/);
    if (m) {
        const s = `${m[2]} ${m[1]}, ${m[3]}${m[4] ? " " + m[4] : ""}`;
        d = new Date(s);
        if (!isNaN(d)) return d.getTime();
    }
    return 0;
}

function formatDisplayDate(date) {
    if (!date) return "";
    try {
        const d = new Date(date);
        if (!isNaN(d)) {
            return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) +
                " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
        }
    } catch {}
    return date;
}

function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str || "";
    return div.innerHTML;
}

function escapeAttr(str) {
    return (str || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ─── Watchlist Functions ─────────────────────────────────────────────────────
const GH_REPO = "canctiwari-sketch/BSEAnnouncementsTracker";
const GH_WL_PATH = "data/watchlist.json";
const GH_TOKEN_KEY = "twc_gh_token";
let wlSyncing = false;
let wlSha = null; // GitHub file SHA for updates

function loadWatchlist() {
    // Load from localStorage first (instant)
    try {
        const raw = localStorage.getItem(WL_KEY);
        watchlist = raw ? JSON.parse(raw) : {};
    } catch { watchlist = {}; }
    updateWatchlistCount();

    // Then fetch from GitHub and merge (async)
    fetchWatchlistFromGitHub();
}

async function fetchWatchlistFromGitHub() {
    try {
        const r = await fetch(`https://raw.githubusercontent.com/${GH_REPO}/main/${GH_WL_PATH}?${Date.now()}`);
        if (!r.ok) return; // File doesn't exist yet
        const remote = await r.json();
        if (typeof remote !== "object" || Array.isArray(remote)) return;

        // Merge remote into local (remote entries we don't have locally)
        let changed = false;
        for (const key in remote) {
            if (!watchlist[key]) {
                watchlist[key] = remote[key];
                changed = true;
            } else {
                // Merge notes
                const localDates = new Set(watchlist[key].notes.map(n => n.date + n.subject));
                for (const note of (remote[key].notes || [])) {
                    if (!localDates.has(note.date + note.subject)) {
                        watchlist[key].notes.push(note);
                        changed = true;
                    }
                }
                // Keep user_note from remote if local is empty
                if (!watchlist[key].user_note && remote[key].user_note) {
                    watchlist[key].user_note = remote[key].user_note;
                    changed = true;
                }
            }
        }
        if (changed) {
            localStorage.setItem(WL_KEY, JSON.stringify(watchlist));
            updateWatchlistCount();
            renderPage();
        }

        // Get SHA for future updates
        const token = localStorage.getItem(GH_TOKEN_KEY);
        if (token) {
            const shaR = await fetch(`https://api.github.com/repos/${GH_REPO}/contents/${GH_WL_PATH}`, {
                headers: { "Authorization": `token ${token}` }
            });
            if (shaR.ok) {
                const shaData = await shaR.json();
                wlSha = shaData.sha;
            }
        }
    } catch {}
}

function saveWatchlist() {
    localStorage.setItem(WL_KEY, JSON.stringify(watchlist));
    updateWatchlistCount();
    syncWatchlistToGitHub(); // Push to GitHub in background
}

async function syncWatchlistToGitHub() {
    const token = localStorage.getItem(GH_TOKEN_KEY);
    if (!token || wlSyncing) return;

    wlSyncing = true;
    try {
        const content = btoa(unescape(encodeURIComponent(JSON.stringify(watchlist, null, 2))));
        const body = {
            message: "Update watchlist",
            content: content,
            branch: "main",
        };
        if (wlSha) body.sha = wlSha;

        const r = await fetch(`https://api.github.com/repos/${GH_REPO}/contents/${GH_WL_PATH}`, {
            method: "PUT",
            headers: {
                "Authorization": `token ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });

        if (r.ok) {
            const data = await r.json();
            wlSha = data.content.sha;
        } else if (r.status === 409) {
            // Conflict — refetch SHA and retry once
            const shaR = await fetch(`https://api.github.com/repos/${GH_REPO}/contents/${GH_WL_PATH}`, {
                headers: { "Authorization": `token ${token}` }
            });
            if (shaR.ok) {
                const shaData = await shaR.json();
                wlSha = shaData.sha;
                body.sha = wlSha;
                const r2 = await fetch(`https://api.github.com/repos/${GH_REPO}/contents/${GH_WL_PATH}`, {
                    method: "PUT",
                    headers: {
                        "Authorization": `token ${token}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(body),
                });
                if (r2.ok) {
                    const data2 = await r2.json();
                    wlSha = data2.content.sha;
                }
            }
        }
    } catch {}
    wlSyncing = false;
}

function setupGitHubToken() {
    const existing = localStorage.getItem(GH_TOKEN_KEY);
    const token = prompt(
        existing
            ? "GitHub token is set. Enter new token to update, or leave empty to keep current:"
            : "Enter your GitHub Personal Access Token (needs 'repo' or 'contents:write' permission).\nThis is stored only in your browser, never in the repo."
    );
    if (token === null) return; // Cancelled
    if (token.trim()) {
        localStorage.setItem(GH_TOKEN_KEY, token.trim());
        syncWatchlistToGitHub(); // Push current watchlist immediately
    }
    renderWatchlistModal();
}

function getWatchlistKey(a) {
    return (a.symbol || "") + "_" + (a.exchange || "");
}

function isInWatchlist(a) {
    return !!watchlist[getWatchlistKey(a)];
}

function addToWatchlistByIdx(idx) {
    const a = window._pageItems[idx];
    if (!a) return;
    // Show inline note popup
    showNotePopup(idx, a);
}

function showNotePopup(idx, a) {
    // Remove any existing popup
    const existing = document.getElementById("wlNotePopup");
    if (existing) existing.remove();

    // Find the "+" button to position near it
    const btn = document.querySelectorAll("#annBody .wl-add-btn")[idx];
    if (!btn) return;

    const popup = document.createElement("div");
    popup.id = "wlNotePopup";
    popup.className = "wl-note-popup";
    popup.innerHTML = `
        <div class="wl-note-popup-header">Add to Watchlist</div>
        <div class="wl-note-popup-company">${escapeHtml(a.company || "")}</div>
        <textarea id="wlNoteInput" class="wl-note-popup-input" placeholder="Add your note (optional)..." rows="3"></textarea>
        <div class="wl-note-popup-actions">
            <button class="wl-note-popup-cancel" onclick="closeNotePopup()">Cancel</button>
            <button class="wl-note-popup-save" onclick="confirmAddToWatchlist(${idx})">Save</button>
        </div>
    `;

    // Position popup near the button
    const rect = btn.getBoundingClientRect();
    popup.style.position = "fixed";
    popup.style.top = Math.min(rect.bottom + 5, window.innerHeight - 220) + "px";
    popup.style.left = Math.max(rect.left, 10) + "px";
    popup.style.zIndex = "1001";

    document.body.appendChild(popup);

    // Focus the textarea
    setTimeout(() => document.getElementById("wlNoteInput").focus(), 50);

    // Close on Escape
    const onKey = (e) => {
        if (e.key === "Escape") { closeNotePopup(); document.removeEventListener("keydown", onKey); }
        if (e.key === "Enter" && e.ctrlKey) { confirmAddToWatchlist(idx); document.removeEventListener("keydown", onKey); }
    };
    document.addEventListener("keydown", onKey);
}

function closeNotePopup() {
    const popup = document.getElementById("wlNotePopup");
    if (popup) popup.remove();
}

function confirmAddToWatchlist(idx) {
    const a = window._pageItems[idx];
    if (!a) return;
    const key = getWatchlistKey(a);
    const userNote = (document.getElementById("wlNoteInput")?.value || "").trim();

    closeNotePopup();

    const note = {
        subject: a.subject || "",
        category: a.category || "",
        ai_summary: a.ai_summary || "",
        date: a.date || "",
        attachment: a.attachment || "",
        added_on: new Date().toISOString(),
        user_note: userNote,
    };
    if (watchlist[key]) {
        const isDupe = watchlist[key].notes.some(n => n.date === note.date && n.subject === note.subject);
        if (!isDupe) {
            watchlist[key].notes.push(note);
        }
        watchlist[key].market_cap_fmt = a.market_cap_fmt || watchlist[key].market_cap_fmt;
        watchlist[key].market_cap = a.market_cap || watchlist[key].market_cap;
    } else {
        watchlist[key] = {
            company: a.company || "Unknown",
            symbol: a.symbol || "",
            exchange: a.exchange || "",
            market_cap: a.market_cap || null,
            market_cap_fmt: a.market_cap_fmt || "N/A",
            notes: [note],
        };
    }
    saveWatchlist();
    renderPage();
}

function removeFromWatchlist(key) {
    delete watchlist[key];
    saveWatchlist();
    renderWatchlistModal();
    renderPage(); // Update checkmarks in table
}

function removeNoteFromWatchlist(key, noteIdx) {
    if (!watchlist[key]) return;
    watchlist[key].notes.splice(noteIdx, 1);
    if (watchlist[key].notes.length === 0) {
        delete watchlist[key];
    }
    saveWatchlist();
    renderWatchlistModal();
    renderPage();
}

function updateWatchlistCount() {
    const el = document.getElementById("wlCount");
    if (el) el.textContent = `(${Object.keys(watchlist).length})`;
}

function openWatchlist() {
    document.getElementById("watchlistOverlay").style.display = "flex";
    renderWatchlistModal();
}

function closeWatchlist() {
    document.getElementById("watchlistOverlay").style.display = "none";
}

function renderWatchlistModal() {
    const body = document.getElementById("wlContent");
    const keys = Object.keys(watchlist).sort((a, b) => {
        return (watchlist[a].company || "").localeCompare(watchlist[b].company || "");
    });

    const hasToken = !!localStorage.getItem(GH_TOKEN_KEY);
    const syncStatus = hasToken
        ? '<span class="wl-sync-status wl-synced">&#9679; Cloud synced &mdash; <a href="#" onclick="event.preventDefault();setupGitHubToken()" style="color:#5a3d8a;font-size:0.78rem">Update token</a></span>'
        : '<span class="wl-sync-status wl-not-synced" onclick="setupGitHubToken()" title="Click to connect">&#9679; Not synced — <a href="#" onclick="event.preventDefault();setupGitHubToken()">Connect GitHub</a></span>';

    if (!keys.length) {
        body.innerHTML = `<div style="padding:8px 0 4px">${syncStatus}</div><div class="wl-empty">No companies in watchlist yet.<br>Click the <strong>+</strong> button on any announcement to add it.</div>`;
        return;
    }

    // Try to get latest market cap from loaded data
    const latestMcap = {};
    allAnnouncements.forEach(a => {
        const k = getWatchlistKey(a);
        if (a.market_cap_fmt && a.market_cap_fmt !== "N/A") {
            latestMcap[k] = a.market_cap_fmt;
        }
    });

    body.innerHTML = `<div style="padding:0 0 8px">${syncStatus}</div>` + keys.map(key => {
        const entry = watchlist[key];
        const mcap = latestMcap[key] || entry.market_cap_fmt || "N/A";
        const companyLink = `<a class="wl-entry-company" href="${screenerLink(entry.company)}" target="_blank" rel="noopener">${escapeHtml(entry.company)}</a>`;
        const exchangeBadge = `<span class="exchange-badge ${(entry.exchange || '').toLowerCase()}">${escapeHtml(entry.exchange || '')}</span>`;

        const notesHtml = entry.notes.map((n, ni) => {
            const catBadge = n.category ? `<span class="wl-note-category">${escapeHtml(n.category)}</span>` : "";
            const subject = n.subject ? escapeHtml(n.subject.length > 100 ? n.subject.slice(0, 97) + "..." : n.subject) : "";
            const ai = n.ai_summary ? `<div class="wl-note-ai">${escapeHtml(n.ai_summary.length > 200 ? n.ai_summary.slice(0, 197) + "..." : n.ai_summary)}</div>` : "";
            const pdfLink = n.attachment ? `<a class="wl-note-pdf" href="${escapeAttr(n.attachment)}" target="_blank">PDF</a>` : "";
            const dateStr = formatDisplayDate(n.date);

            const userNoteHtml = n.user_note ? `<div class="wl-user-note">${escapeHtml(n.user_note)}</div>` : "";

            return `<div class="wl-note">
                <div class="wl-note-body">
                    ${catBadge}<span class="wl-note-subject">${subject}</span>
                    ${userNoteHtml}
                    ${ai}
                </div>
                <div class="wl-note-meta">
                    <span class="wl-note-date">${escapeHtml(dateStr)}</span>
                    ${pdfLink}
                    <button class="wl-note-remove" onclick="removeNoteFromWatchlist('${escapeAttr(key)}',${ni})" title="Remove this note">&times;</button>
                </div>
            </div>`;
        }).join("");

        const userNote = entry.user_note || "";

        return `<div class="wl-entry">
            <div class="wl-entry-header">
                <div class="wl-entry-left">
                    ${companyLink} ${exchangeBadge}
                    <span class="wl-entry-mcap">${escapeHtml(mcap)}</span>
                </div>
                <button class="wl-remove-btn" onclick="removeFromWatchlist('${escapeAttr(key)}')">Remove All</button>
            </div>
            ${notesHtml}
            <div class="wl-user-note">
                <textarea placeholder="Add your personal note..." onchange="updateUserNote('${escapeAttr(key)}', this.value)" onblur="updateUserNote('${escapeAttr(key)}', this.value)">${escapeHtml(userNote)}</textarea>
            </div>
        </div>`;
    }).join("");
}

function updateUserNote(key, value) {
    if (!watchlist[key]) return;
    watchlist[key].user_note = value;
    saveWatchlist();
}

function exportWatchlist() {
    const data = JSON.stringify(watchlist, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `watchlist_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

function importWatchlist(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const imported = JSON.parse(e.target.result);
            if (typeof imported !== "object" || Array.isArray(imported)) {
                alert("Invalid watchlist file.");
                return;
            }
            // Merge: imported entries get added, existing entries keep their data
            for (const key in imported) {
                if (watchlist[key]) {
                    // Merge notes (avoid duplicates)
                    const existingDates = new Set(watchlist[key].notes.map(n => n.date + n.subject));
                    for (const note of (imported[key].notes || [])) {
                        if (!existingDates.has(note.date + note.subject)) {
                            watchlist[key].notes.push(note);
                        }
                    }
                    // Keep user_note if not already set
                    if (!watchlist[key].user_note && imported[key].user_note) {
                        watchlist[key].user_note = imported[key].user_note;
                    }
                } else {
                    watchlist[key] = imported[key];
                }
            }
            saveWatchlist();
            renderWatchlistModal();
            renderPage();
            alert(`Imported ${Object.keys(imported).length} companies.`);
        } catch {
            alert("Failed to parse watchlist file.");
        }
    };
    reader.readAsText(file);
    event.target.value = ""; // Reset file input
}

// ─── Company Lookup ───────────────────────────────────────────────────────────

const REPO = "canctiwari-sketch/BSEAnnouncementsTracker";
let lookupSelectedCompany = null;   // { name, scrip_code, nse_symbol }
let lookupPollTimer = null;
let researchPollTimer = null;
let lookupSuggestIdx = -1;
let scripsData = null;  // Full BSE company list — loaded once on first Lookup open

let scripsLoading = null;  // Promise while loading, so concurrent calls await the same fetch

async function loadScrips() {
    if (scripsData) return;
    if (scripsLoading) return scripsLoading;  // Already in-flight, wait for it
    scripsLoading = (async () => {
        try {
            const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/data/scrips.json?v=${Date.now()}`);
            if (r.ok) {
                const raw = await r.json();
                // Build BSE map keyed by ScripCode, merge NSE symbols from NSE-only entries
                const bseMap = new Map();
                const nseSymbolByName = new Map();
                // First pass: collect NSE symbols from NSE-only entries (no ScripCode)
                raw.forEach(s => {
                    if (!s.ScripCode && s.NSESymbol && s.ScripName) {
                        nseSymbolByName.set(s.ScripName.toLowerCase().trim(), s.NSESymbol);
                        nseSymbolByName.set((s.IssuerName || "").toLowerCase().trim(), s.NSESymbol);
                    }
                });
                // Second pass: build BSE entries, merging NSE symbol if missing
                const nseOnlyList = [];
                raw.forEach(s => {
                    const name = s.ScripName || s.IssuerName || "";
                    if (!s.ScripCode) {
                        // NSE-only / SME entries — include them directly
                        if (s.NSESymbol && name) {
                            nseOnlyList.push({ name, scrip_code: "", nse_symbol: s.NSESymbol });
                        }
                        return;
                    }
                    const nse = s.NSESymbol ||
                        nseSymbolByName.get(name.toLowerCase().trim()) ||
                        nseSymbolByName.get((s.IssuerName || "").toLowerCase().trim()) || "";
                    bseMap.set(String(s.ScripCode), { name, scrip_code: String(s.ScripCode), nse_symbol: nse });
                });
                scripsData = [...bseMap.values(), ...nseOnlyList]
                    .filter(s => s.name)
                    .sort((a, b) => a.name.localeCompare(b.name));
            }
        } catch {}
        // Fallback: build from loaded announcements if fetch failed
        if (!scripsData || !scripsData.length) {
            const seen = new Map();
            (allAnnouncements || []).forEach(a => {
                const code = a.symbol || "";
                if (!code || a.exchange !== "BSE") return;
                if (!seen.has(code)) seen.set(code, { name: a.company || "", scrip_code: code, nse_symbol: "" });
            });
            scripsData = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
        }
    })();
    return scripsLoading;
}

function buildCompanyList() {
    const list = scripsData ? [...scripsData] : [];
    // Also include NSE-listed companies from insider trades (covers NSE-only + SME)
    const seen = new Set(list.map(s => s.name.toLowerCase().trim()));
    (allInsiderTrades || []).forEach(t => {
        if (!t.nse_symbol || !t.company) return;
        const key = t.company.toLowerCase().trim();
        if (!seen.has(key)) {
            list.push({ name: t.company, scrip_code: "", nse_symbol: t.nse_symbol });
            seen.add(key);
        }
    });
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
}

async function openLookup() {
    showTab('research');
}

function closeLookup() {
    hideLookupSuggest();
    clearInterval(lookupPollTimer);
}

function onLookupInput() {
    const q = document.getElementById("lookupInput").value.trim().toLowerCase();
    document.getElementById("lookupFetchBtn").disabled = true;
    document.getElementById("researchBtn").disabled = true;
    lookupSelectedCompany = null;
    lookupSuggestIdx = -1;

    if (q.length < 2) { hideLookupSuggest(); return; }

    const companies = buildCompanyList();
    const matches = companies.filter(c => c.name.toLowerCase().includes(q)).slice(0, 10);

    if (!matches.length) { hideLookupSuggest(); return; }

    const suggest = document.getElementById("lookupSuggest");
    suggest.innerHTML = matches.map((c, i) => {
        const codeLabel = c.scrip_code ? `BSE ${c.scrip_code}` : (c.nse_symbol ? `NSE ${c.nse_symbol}` : "");
        return `<div class="lookup-suggest-item" data-idx="${i}"
              onmousedown="selectLookupCompany(${i})"
              onmouseover="lookupSuggestIdx=${i};highlightSuggest()">
            <span class="lookup-suggest-name">${escapeHtml(c.name)}</span>
            <span class="lookup-suggest-code">${escapeHtml(codeLabel)}</span>
         </div>`;
    }).join("");
    suggest._matches = matches;
    suggest.style.display = "block";
}

function onLookupKeyDown(e) {
    const suggest = document.getElementById("lookupSuggest");
    if (suggest.style.display === "none") {
        if (e.key === "Enter" && lookupSelectedCompany) triggerLookup();
        return;
    }
    const items = suggest.querySelectorAll(".lookup-suggest-item");
    if (e.key === "ArrowDown") {
        e.preventDefault();
        lookupSuggestIdx = Math.min(lookupSuggestIdx + 1, items.length - 1);
        highlightSuggest();
    } else if (e.key === "ArrowUp") {
        e.preventDefault();
        lookupSuggestIdx = Math.max(lookupSuggestIdx - 1, 0);
        highlightSuggest();
    } else if (e.key === "Enter") {
        e.preventDefault();
        if (lookupSuggestIdx >= 0) selectLookupCompany(lookupSuggestIdx);
        else if (lookupSelectedCompany) triggerLookup();
    } else if (e.key === "Escape") {
        hideLookupSuggest();
    }
}

function highlightSuggest() {
    const items = document.querySelectorAll(".lookup-suggest-item");
    items.forEach((el, i) => el.classList.toggle("active", i === lookupSuggestIdx));
}

function selectLookupCompany(idx) {
    const suggest = document.getElementById("lookupSuggest");
    const matches = suggest._matches || [];
    if (idx < 0 || idx >= matches.length) return;
    lookupSelectedCompany = matches[idx];
    document.getElementById("lookupInput").value = lookupSelectedCompany.name;
    document.getElementById("lookupFetchBtn").disabled = false;
    document.getElementById("researchBtn").disabled = false;
    hideLookupSuggest();
}

function hideLookupSuggest() {
    document.getElementById("lookupSuggest").style.display = "none";
}

async function triggerLookup() {
    if (!lookupSelectedCompany) return;

    if (!lookupSelectedCompany.scrip_code) {
        setLookupStatus("⚠️ This company has no BSE listing — history lookup requires a BSE scrip code. You can still use 🔬 Deep Research.", "error");
        return;
    }

    const token = localStorage.getItem(GH_TOKEN_KEY);
    if (!token) {
        setLookupStatus("⚠️ GitHub token required. Set it via the Watchlist sync setup.", "error");
        return;
    }

    // Clear any previous results
    document.getElementById("lookupResults").style.display = "none";
    sessionStorage.removeItem("lookup_result");
    // Record dispatch time so polling ignores the pre-existing (stale) file
    const lookupDispatchTime = new Date().toISOString();
    window._lookupDispatchTime = lookupDispatchTime;

    setLookupStatus(`⟳ Dispatching workflow for ${lookupSelectedCompany.name}...`, "loading");

    try {
        const resp = await fetch(
            `https://api.github.com/repos/${REPO}/actions/workflows/company-lookup.yml/dispatches`,
            {
                method: "POST",
                headers: {
                    Authorization: `token ${token}`,
                    Accept: "application/vnd.github.v3+json",
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    ref: "main",
                    inputs: {
                        company_name: lookupSelectedCompany.name,
                        scrip_code: lookupSelectedCompany.scrip_code || "",
                        nse_symbol: lookupSelectedCompany.nse_symbol || lookupSelectedCompany.symbol || "",
                    },
                }),
            }
        );

        if (!resp.ok) {
            let detail = "";
            try {
                const j = await resp.json();
                detail = j.message || JSON.stringify(j);
            } catch {}
            setLookupStatus(`⚠️ GitHub API ${resp.status}: ${detail || "workflow dispatch failed"}`, "error");
            return;
        }
    } catch (e) {
        setLookupStatus(`⚠️ Network error: ${e.message}`, "error");
        return;
    }

    // Poll for result file (appears after workflow completes in ~1-2 min)
    const scrip = lookupSelectedCompany.scrip_code;
    const name = lookupSelectedCompany.name;
    let elapsed = 0;
    clearInterval(lookupPollTimer);

    setLookupStatus(`⟳ Workflow running... fetching 3 years of ${name} announcements. This takes about 1-2 minutes.`, "loading");

    lookupPollTimer = setInterval(async () => {
        elapsed += 10;
        const mins = Math.floor(elapsed / 60);
        const secs = elapsed % 60;
        const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
        setLookupStatus(`⟳ Fetching ${name} history... (${timeStr} elapsed)`, "loading");

        const data = await pollLookupResult(scrip);
        // Only accept a result generated AFTER this dispatch (ignore the
        // stale committed file from a previous run).
        const fresh = data && data.fetched_at &&
            data.fetched_at > (window._lookupDispatchTime || "");
        if (fresh) {
            clearInterval(lookupPollTimer);
            sessionStorage.setItem("lookup_result", JSON.stringify(data));
            renderLookupResults(data);
        } else if (elapsed > 540) {
            clearInterval(lookupPollTimer);
            setLookupStatus("⚠️ Timed out after 9 minutes. Check GitHub Actions for errors.", "error");
        }
    }, 10000);
}

async function pollLookupResult(scripCode) {
    // Use the GitHub contents API (token'd) instead of raw.githubusercontent —
    // raw.* is CDN-cached ~5 min and would keep returning the stale file.
    try {
        const token = localStorage.getItem(GH_TOKEN_KEY);
        const url = `https://api.github.com/repos/${REPO}/contents/data/lookup/${scripCode}.json?ref=main&t=${Date.now()}`;
        const headers = { Accept: "application/vnd.github.v3+json" };
        if (token) headers.Authorization = `token ${token}`;
        const r = await fetch(url, { headers, cache: "no-store" });
        if (r.ok) {
            const j = await r.json();
            if (j.content) {
                const decoded = decodeURIComponent(escape(atob(j.content.replace(/\n/g, ""))));
                return JSON.parse(decoded);
            }
        }
    } catch {}
    return null;
}

function renderLookupResults(data) {
    document.getElementById("lookupStatus").style.display = "none";

    const title = document.getElementById("lookupResultTitle");
    const fromDate = data.from_date ? data.from_date.slice(0, 10) : "";
    const toDate = data.to_date ? data.to_date.slice(0, 10) : "";
    title.textContent = `${data.company} — ${data.total} announcements (${fromDate} to ${toDate})`;

    const body = document.getElementById("lookupBody");
    if (!data.announcements || !data.announcements.length) {
        body.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:20px;color:#999">No important announcements found for this period.</td></tr>`;
    } else {
        body.innerHTML = data.announcements.map(a => {
            const dateStr = formatDisplayDate(a.date);
            const cat = a.category || "Other";
            const catClass = `cat-badge cat-${cat.toLowerCase().replace(/[^a-z]+/g, '-')}`;
            const summary = a.ai_summary
                ? escapeHtml(a.ai_summary)
                : `<span style="color:#aaa">${escapeHtml(a.subject || '')}</span>`;
            const pdfLink = a.attachment
                ? `<a href="${escapeAttr(a.attachment)}" target="_blank" class="lookup-pdf-link">PDF</a>` : "—";
            return `<tr>
                <td class="lookup-date">${escapeHtml(dateStr)}</td>
                <td><span class="${catClass}">${escapeHtml(cat)}</span></td>
                <td class="lookup-summary">${summary}</td>
                <td>${pdfLink}</td>
            </tr>`;
        }).join("");
    }

    document.getElementById("lookupResults").style.display = "block";
}

function setLookupStatus(msg, type = "") {
    const el = document.getElementById("lookupStatus");
    el.style.display = "block";
    el.textContent = msg;
    el.className = `lookup-status ${type}`;
}

async function clearLookup() {
    clearInterval(lookupPollTimer);
    sessionStorage.removeItem("lookup_result");
    document.getElementById("lookupResults").style.display = "none";
    document.getElementById("lookupStatus").style.display = "none";
    document.getElementById("lookupInput").value = "";
    document.getElementById("lookupFetchBtn").disabled = true;
    document.getElementById("researchBtn").disabled = true;
    lookupSelectedCompany = null;

    // Delete the file from GitHub if we have a token and a scrip code
    const token = localStorage.getItem(GH_TOKEN_KEY);
    if (!token || !lookupSelectedCompany) return;

    try {
        const scrip = lookupSelectedCompany?.scrip_code;
        if (!scrip) return;
        const infoResp = await fetch(
            `https://api.github.com/repos/${REPO}/contents/data/lookup/${scrip}.json`,
            { headers: { Authorization: `token ${token}`, Accept: "application/vnd.github.v3+json" } }
        );
        if (!infoResp.ok) return;
        const info = await infoResp.json();
        await fetch(
            `https://api.github.com/repos/${REPO}/contents/data/lookup/${scrip}.json`,
            {
                method: "DELETE",
                headers: { Authorization: `token ${token}`, Accept: "application/vnd.github.v3+json", "Content-Type": "application/json" },
                body: JSON.stringify({ message: `Remove lookup: ${scrip}`, sha: info.sha }),
            }
        );
    } catch {}
}

// ─── Stock Research ───────────────────────────────────────────────────────────

async function triggerResearch() {
    if (!lookupSelectedCompany) return;

    const token = localStorage.getItem(GH_TOKEN_KEY);
    if (!token) {
        setLookupStatus("⚠️ GitHub token required. Set it via the Watchlist sync setup.", "error");
        return;
    }

    setLookupStatus(`⟳ Dispatching research workflow for ${lookupSelectedCompany.name}... This will take ~5-10 minutes.`, "loading");

    // Use NSE symbol from scrips.json (already stored in lookupSelectedCompany)
    const nseSymbol = lookupSelectedCompany.nse_symbol || "";

    try {
        const resp = await fetch(
            `https://api.github.com/repos/${REPO}/actions/workflows/stock-research.yml/dispatches`,
            {
                method: "POST",
                headers: {
                    Authorization: `token ${token}`,
                    Accept: "application/vnd.github.v3+json",
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    ref: "main",
                    inputs: {
                        company_name: lookupSelectedCompany.name,
                        scrip_code: lookupSelectedCompany.scrip_code || "",
                        nse_symbol: nseSymbol,
                    },
                }),
            }
        );
        if (!resp.ok) {
            let detail = "";
            try {
                const j = await resp.json();
                detail = j.message || JSON.stringify(j);
            } catch {}
            setLookupStatus(`⚠️ GitHub API ${resp.status}: ${detail || "workflow dispatch failed"}`, "error");
            return;
        }
    } catch (e) {
        setLookupStatus(`⚠️ Network error: ${e.message}`, "error");
        return;
    }

    // Poll for .docx file
    const scrip = lookupSelectedCompany.scrip_code;
    const name = lookupSelectedCompany.name;
    let elapsed = 0;
    clearInterval(researchPollTimer);

    // Immediate first check (in case file already exists from prior run)
    const foundImmediate = await pollResearchResult(scrip, name);
    if (foundImmediate) return;

    researchPollTimer = setInterval(async () => {
        elapsed += 15;
        const mins = Math.floor(elapsed / 60);
        const secs = elapsed % 60;
        const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
        setLookupStatus(`⟳ Generating deep research report for ${name}... (${timeStr} elapsed)`, "loading");

        const found = await pollResearchResult(scrip, name);
        if (found) {
            clearInterval(researchPollTimer);
        } else if (elapsed > 900) {
            clearInterval(researchPollTimer);
            setLookupStatus("⚠️ Timed out after 15 minutes. Check GitHub Actions for errors.", "error");
        }
    }, 15000);
}

async function pollResearchResult(scripCode, companyName) {
    // Strategy 1: direct HEAD check on expected filename (no caching/rate-limit issues)
    const expectedFilename = `${companyName.replace(/ /g, '_')}_${scripCode}_Analysis_Report.docx`;
    const rawUrl = `https://raw.githubusercontent.com/${REPO}/main/data/research/${encodeURIComponent(expectedFilename)}`;
    try {
        const r = await fetch(`${rawUrl}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
        if (r.ok) {
            showResearchDownload(rawUrl, companyName, expectedFilename);
            return true;
        }
    } catch {}

    // Strategy 2: fall back to directory listing with cache-bust
    try {
        const url = `https://api.github.com/repos/${REPO}/contents/data/research?t=${Date.now()}`;
        const token = localStorage.getItem(GH_TOKEN_KEY);
        const headers = { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' };
        if (token) headers['Authorization'] = `token ${token}`;
        const r = await fetch(url, { headers, cache: 'no-store' });
        if (!r.ok) return false;
        const files = await r.json();
        if (!Array.isArray(files)) return false;
        const match = files.find(f => f.name.includes(scripCode) && f.name.endsWith(".docx"));
        if (match) {
            showResearchDownload(match.download_url, companyName, match.name);
            return true;
        }
    } catch {}
    return false;
}

function showResearchDownload(downloadUrl, companyName, fileName) {
    const statusEl = document.getElementById("lookupStatus");
    statusEl.style.display = "block";
    statusEl.className = "lookup-status research-ready";
    statusEl.innerHTML = `✅ Research report ready for <strong>${escapeHtml(companyName)}</strong> —
        <a href="${escapeAttr(downloadUrl)}" download="${escapeAttr(fileName)}" class="research-download-link">⬇ Download .docx</a>
        <button class="research-clear-btn" onclick="clearResearch('${escapeAttr(fileName)}')">Remove</button>`;
}

async function clearResearch(scripCode) {
    clearInterval(researchPollTimer);
    const token = localStorage.getItem(GH_TOKEN_KEY);
    if (!token) return;
    try {
        // Find and delete the file
        const url = `https://api.github.com/repos/${REPO}/contents/data/research?t=${Date.now()}`;
        const r = await fetch(url, { headers: { Authorization: `token ${token}`, 'Cache-Control': 'no-cache' } });
        if (!r.ok) return;
        const files = await r.json();
        const match = files.find(f => f.name.includes(scripCode) && f.name.endsWith(".docx"));
        if (!match) return;
        await fetch(
            `https://api.github.com/repos/${REPO}/contents/data/research/${match.name}`,
            {
                method: "DELETE",
                headers: { Authorization: `token ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify({ message: `Remove research: ${match.name}`, sha: match.sha }),
            }
        );
    } catch {}
    document.getElementById("lookupStatus").style.display = "none";
}

// ═══════════════════════════════════════════════════════════════════════════
// INSIDER TRADES
// ═══════════════════════════════════════════════════════════════════════════

let allInsiderTrades = [];
let insiderFiltered = [];
let insiderSort = { col: "date", dir: "desc" };
let insiderPage = 1;
let aggSort = { col: "total_value", dir: "desc" };
const INSIDER_PAGE_SIZE = 100;
let insiderLoaded = false;

// ─── Tab ─────────────────────────────────────────────────────────────────────
let interviewsLoaded = false;
let allInterviews = [];

function showTab(tab) {
    const TABS = { ann: "annTab", insider: "insiderTab", interviews: "interviewsTab", disclosure: "disclosureTab", annual: "annualTab", relstrength: "relStrengthTab", usmovers: "usMoversTab", research: "researchTab" };
    const BTNS = { ann: "tabAnn", insider: "tabInsider", interviews: "tabInterviews", disclosure: "tabDisclosure", annual: "tabAnnual", relstrength: "tabRelStrength", usmovers: "tabUsMovers", research: "tabResearch" };
    Object.keys(TABS).forEach(t => {
        const el = document.getElementById(TABS[t]);
        if (el) el.style.display = t === tab ? "" : "none";
        const btn = document.getElementById(BTNS[t]);
        if (btn) btn.classList.toggle("tab-active", t === tab);
    });
    // On a phone the tab bar scrolls sideways; centre the active tab in it.
    // Sets scrollLeft on the bar only — never scrolls the page vertically.
    const bar = document.querySelector(".tab-bar");
    const activeBtn = document.getElementById(BTNS[tab]);
    if (bar && activeBtn && bar.scrollWidth > bar.clientWidth) {
        bar.scrollTo({ left: activeBtn.offsetLeft - (bar.clientWidth - activeBtn.offsetWidth) / 2, behavior: "smooth" });
    }
    if (tab === "insider" && !insiderLoaded) fetchInsiderData();
    if (tab === "interviews" && !interviewsLoaded) fetchInterviews();
    if (tab === "disclosure" && !disclosureLoaded) fetchDisclosure();
    if (tab === "annual" && !annualLoaded) fetchAnnual();
    if (tab === "relstrength" && !relStrengthLoaded) fetchRelStrength();
    if (tab === "usmovers" && !usMoversLoaded) fetchUsMovers();
    if (tab === "research") {
        loadScrips();
        setTimeout(() => {
            const inp = document.getElementById("lookupInput");
            if (inp && !inp.disabled) inp.focus();
        }, 80);
        const cached = sessionStorage.getItem("lookup_result");
        if (cached) { try { renderLookupResults(JSON.parse(cached)); } catch {} }
    }
}

// ─── Disclosure Style ─────────────────────────────────────────────────────────
let disclosureLoaded = false;
let allDisclosure = [];
let dscSort = { col: "date", dir: "desc" };   // latest filings first

async function fetchDisclosure() {
    const status = document.getElementById("dscStatus");
    if (status) { status.textContent = "Loading disclosure profiles..."; status.className = "status loading"; }
    try {
        const r = await fetch("https://raw.githubusercontent.com/canctiwari-sketch/BSEAnnouncementsTracker/main/data/comm_profile.json?t=" + Date.now());
        if (!r.ok) throw new Error("HTTP " + r.status);
        const data = await r.json();
        allDisclosure = data.rows || [];
        disclosureLoaded = true;
        const sel = document.getElementById("dscQuarter");
        if (sel) sel.innerHTML = '<option value="">All</option>' +
            (data.quarters || []).map(q => `<option value="${q}">${q}</option>`).join("");
        renderDisclosure();
    } catch (e) {
        if (status) { status.textContent = "Failed to load: " + e.message; status.className = "status error"; }
    }
}

// Derive status; old rows (past quarters) have no status field -> their
// concall window is long closed, so presentation+no-concall = confirmed.
function _dscStatus(r) {
    if (r.status) return r.status;
    if (r.presentation && r.concall) return "both";
    if (r.presentation && !r.concall) return "pres_only";
    if (r.concall && !r.presentation) return "call_only";
    return "none";
}

// Prior-quarter tell: did this company hold a concall last quarter? Green =
// it skipped the call last quarter too, so "presentation only" this quarter
// is likely its genuine habit. Amber = it did hold one, so a missing call
// this quarter is probably just timing.
function _dscPrevCell(r) {
    if (r.prev_concall == null) return '<span style="color:#ccc">—</span>';
    const q = r.prev_quarter ? ` (${r.prev_quarter})` : "";
    return r.prev_concall
        ? `<span style="color:#92400e" title="Held a concall last quarter${q} — this quarter's call may still be coming">Did concall${q}</span>`
        : `<span style="color:#065f46;font-weight:600" title="Skipped the concall last quarter${q} too — likely a genuine presentation-only company">No concall${q}</span>`;
}

function _dscFiltered() {
    const q = document.getElementById("dscQuarter")?.value || "";
    const bucket = document.getElementById("dscBucket")?.value || "pres_no_call";
    const minM = parseFloat(document.getElementById("dscMinMcap")?.value) || 0;
    const maxM = parseFloat(document.getElementById("dscMaxMcap")?.value) || 0;
    const dateFrom = document.getElementById("dscDateFrom")?.value || "";
    const dateTo = document.getElementById("dscDateTo")?.value || "";
    const fromTs = dateFrom ? new Date(dateFrom + "T00:00:00").getTime() : 0;
    const toTs = dateTo ? new Date(dateTo + "T23:59:59").getTime() : Infinity;
    const prevQ = document.getElementById("dscPrevQ")?.value || "";
    const search = (document.getElementById("dscSearch")?.value || "").toLowerCase();
    let rows = allDisclosure.filter(r => {
        if (q && r.quarter !== q) return false;
        if (prevQ === "no_call" && r.prev_concall !== false) return false;
        if (prevQ === "did_call" && r.prev_concall !== true) return false;
        if (prevQ === "unknown" && r.prev_concall != null) return false;
        // unknown mcap (null) passes unless a min/max filter is explicitly set
        if (minM && (r.mcap_cr == null || r.mcap_cr < minM)) return false;
        if (maxM && (r.mcap_cr == null || r.mcap_cr > maxM)) return false;
        if ((dateFrom || dateTo) && r.date) {
            const ts = new Date(r.date).getTime();
            if (!(ts >= fromTs && ts <= toTs)) return false;
        }
        if (search && !(r.company || "").toLowerCase().includes(search)) return false;
        const st = _dscStatus(r);
        if (bucket === "pres_no_call") return st === "pres_only" || st === "pending";
        if (bucket === "pending") return st === "pending";
        if (bucket === "both") return st === "both";
        if (bucket === "call_no_pres") return st === "call_only";
        return true;
    });
    const dir = dscSort.dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
        let x = a[dscSort.col], y = b[dscSort.col];
        if (typeof x === "string") { x = x.toLowerCase(); y = (y || "").toLowerCase(); }
        if (x < y) return -dir;
        if (x > y) return dir;
        return (b.mcap_cr || 0) - (a.mcap_cr || 0);   // same day: bigger company first
    });
    return rows;
}

function renderDisclosure() {
    const body = document.getElementById("dscBody");
    if (!body) return;
    const rows = _dscFiltered();
    const status = document.getElementById("dscStatus");
    if (status) { status.textContent = `${rows.length} company-quarters`; status.className = "status"; }
    if (!rows.length) {
        body.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:24px;color:#999">No matches.</td></tr>';
        return;
    }
    const yes = '<span class="dsc-yes">✓ Yes</span>';
    const no = '<span class="dsc-no">— No</span>';
    const STATUS = {
        pres_only: '<span class="dsc-badge dsc-b-pres">Presentation only</span>',
        pending:   '<span class="dsc-badge dsc-b-pend">Pending</span>',
        both:      '<span class="dsc-badge dsc-b-both">Both</span>',
        call_only: '<span class="dsc-badge dsc-b-call">Concall only</span>',
        none:      '—',
    };
    const fmtD = s => { const d = new Date(s); return isNaN(d) ? (s || "—") : d.toLocaleDateString("en-IN", {day:"2-digit", month:"short", year:"numeric"}); };
    body.innerHTML = rows.map(r => {
        const g = `https://www.google.com/search?q=${encodeURIComponent(r.company + " screener.in")}`;
        return `<tr>
            <td class="dsc-c-co"><a href="${g}" target="_blank" rel="noopener" class="company-link">${escapeHtml(r.company)}</a></td>
            <td class="dsc-c-mcap${r.mcap_cr == null ? " dsc-c-na" : ""}" style="text-align:right">${r.mcap_cr == null ? '<span style="color:#bbb">N/A</span>' : Math.round(r.mcap_cr).toLocaleString("en-IN")}</td>
            <td class="dsc-c-q">${escapeHtml(r.quarter)}</td>
            <td class="dsc-c-date">${fmtD(r.date)}</td>
            <td class="dsc-c-pres">${r.presentation ? yes : no}</td>
            <td class="dsc-c-call">${r.concall ? yes : no}</td>
            <td class="dsc-c-prev">${_dscPrevCell(r)}</td>
            <td class="dsc-c-st">${STATUS[_dscStatus(r)] || "—"}</td>
        </tr>`;
    }).join("");
}

function sortDisclosure(col) {
    if (dscSort.col === col) dscSort.dir = dscSort.dir === "asc" ? "desc" : "asc";
    else dscSort = { col, dir: col === "company" ? "asc" : "desc" };
    renderDisclosure();
}

function exportDisclosure() {
    const rows = _dscFiltered();
    if (!rows.length) return;
    const STLABEL = { pres_only: "Presentation only", pending: "Pending", both: "Both", call_only: "Concall only", none: "" };
    const data = rows.map(r => ({
        Company: r.company, Symbol: r.symbol, "MCap (Cr)": Math.round(r.mcap_cr),
        Quarter: r.quarter, Date: r.date || "",
        "Presentation Date": r.pres_date || "", "Concall Date": r.call_date || "",
        Presentation: r.presentation ? "Yes" : "No",
        "Concall/Transcript": r.concall ? "Yes" : "No",
        "Last Q Concall": r.prev_concall == null ? "" : (r.prev_concall ? "Yes" : "No"),
        "Last Q": r.prev_quarter || "",
        Status: STLABEL[_dscStatus(r)] || "",
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Disclosure");
    XLSX.writeFile(wb, "disclosure_style.xlsx");
}

// ─── Relative Strength ───────────────────────────────────────────────────────
let relStrengthLoaded = false;
let allRelStrength = [];
let rsMeta = {};
let rsSort = { col: "rs", dir: "desc" };

async function fetchRelStrength() {
    const status = document.getElementById("rsStatus");
    if (status) { status.textContent = "Loading relative strength..."; status.className = "status loading"; }
    try {
        const r = await fetch("https://raw.githubusercontent.com/canctiwari-sketch/BSEAnnouncementsTracker/main/data/rel_strength.json?t=" + Date.now());
        if (!r.ok) throw new Error("HTTP " + r.status);
        const data = await r.json();
        allRelStrength = data.rows || [];
        rsMeta = data;
        relStrengthLoaded = true;
        renderRsSectors();
        renderRelStrength();
    } catch (e) {
        if (status) { status.textContent = "Failed to load: " + e.message; status.className = "status error"; }
    }
}

const RS_BUCKET_RANK = { large: 4, mid: 3, small: 2, micro: 1 };

function _rsFiltered() {
    const bucket = document.getElementById("rsBucket")?.value || "all";
    const cap = document.getElementById("rsCap")?.value || "";
    const minM = parseFloat(document.getElementById("rsMinMcap")?.value) || 0;
    const maxM = parseFloat(document.getElementById("rsMaxMcap")?.value) || 0;
    const hideSme = document.getElementById("rsHideSme")?.checked;
    const search = (document.getElementById("rsSearch")?.value || "").toLowerCase();
    let rows = allRelStrength.filter(r => {
        if (cap && r.bucket !== cap) return false;   // cap filter needs known mcap
        if (minM && (r.mcap_cr == null || r.mcap_cr < minM)) return false;
        if (maxM && (r.mcap_cr == null || r.mcap_cr > maxM)) return false;
        if (hideSme && r.sme) return false;
        if (search && !(`${r.name} ${r.symbol}`).toLowerCase().includes(search)) return false;
        if (bucket === "outperform") return r.rs != null && r.rs > 0;
        if (bucket === "underperform") return r.rs != null && r.rs < 0;
        if (bucket === "outperform3m") return r.rs_3m != null && r.rs_3m > 0;
        if (bucket === "underperform3m") return r.rs_3m != null && r.rs_3m < 0;
        if (bucket === "outperform_both") return r.rs != null && r.rs > 0 && r.rs_3m != null && r.rs_3m > 0;
        if (bucket === "near_high") return r.from_hi != null && r.from_hi >= -5;
        return true;
    });
    const dir = rsSort.dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
        let x, y;
        if (rsSort.col === "bucket") {   // sort by cap size, not alphabetically
            x = RS_BUCKET_RANK[a.bucket] || 0; y = RS_BUCKET_RANK[b.bucket] || 0;
        } else {
            x = a[rsSort.col]; y = b[rsSort.col];
        }
        if (x == null) return 1;
        if (y == null) return -1;
        if (typeof x === "string") { x = x.toLowerCase(); y = (y || "").toLowerCase(); }
        return x < y ? -dir : x > y ? dir : 0;
    });
    return rows;
}

// Sector rotation: which NSE sector indices are leading or lagging. Sorted by
// the period whose heading was clicked (1 week by default).
let rsSectorSort = "pct_7d";

function renderRsSectors() {
    const box = document.getElementById("rsSectors");
    const sectors = [...(rsMeta.sectors || [])];
    if (!box) return;
    box.style.display = sectors.length ? "" : "none";
    sectors.sort((a, b) => (b[rsSectorSort] ?? -999) - (a[rsSectorSort] ?? -999));
    const cell = v => {
        if (v == null) return '<td style="color:#bbb">N/A</td>';
        const strength = Math.min(Math.abs(v) / 12, 1) * 0.35;
        const bg = v >= 0 ? `rgba(16,185,129,${strength})` : `rgba(239,68,68,${strength})`;
        return `<td style="background:${bg}">${v >= 0.05 ? "+" : ""}${v.toFixed(1).replace("-0.0", "0.0")}%</td>`;
    };
    const head = (key, label) => `<th class="sortable${rsSectorSort === key ? " rs-sec-on" : ""}" onclick="sortRsSectors('${key}')">${label}${rsSectorSort === key ? " ▼" : ""}</th>`;
    const table = list => `<table><thead><tr><th>Sector</th>${head("pct_7d", "1 week")}${head("pct_1m", "1 month")}${head("pct_3m", "3 months")}</tr></thead><tbody>`
        + list.map(s => `<tr><td>${escapeHtml(s.name)}</td>${cell(s.pct_7d)}${cell(s.pct_1m)}${cell(s.pct_3m)}</tr>`).join("") + "</tbody></table>";
    const half = Math.ceil(sectors.length / 2);
    document.getElementById("rsSectorBody").innerHTML = table(sectors.slice(0, half)) + table(sectors.slice(half));
}

function sortRsSectors(key) {
    rsSectorSort = key;
    renderRsSectors();
}

function renderRelStrength() {
    const body = document.getElementById("rsBody");
    if (!body) return;
    const rows = _rsFiltered();
    const status = document.getElementById("rsStatus");
    if (status) {
        const bp = rsMeta.benchmark_pct, bp3 = rsMeta.benchmark_pct_3m;
        const fmt = v => `${v > 0 ? "+" : ""}${v}%`;
        status.textContent = `${rows.length} stocks · as of ${rsMeta.latest_date}` +
            (bp != null ? ` · ${rsMeta.benchmark} 7D: ${fmt(bp)}` : "") +
            (bp3 != null ? ` · 3M: ${fmt(bp3)}` : "");
        status.className = "status";
    }
    if (!rows.length) {
        body.innerHTML = '<tr><td colspan="11" style="text-align:center;padding:24px;color:#999">No matches.</td></tr>';
        return;
    }
    const pctCell = v => v == null ? '<span style="color:#bbb">N/A</span>'
        : `<span style="color:${v >= 0 ? "#065f46" : "#b91c1c"};font-weight:600">${v > 0 ? "+" : ""}${v.toFixed(2)}%</span>`;
    const hiCell = v => v == null ? '<span style="color:#bbb">N/A</span>'
        : v >= -2 ? `<span class="dsc-badge dsc-b-both">${v === 0 ? "At high" : v.toFixed(1) + "%"}</span>`
        : `${v.toFixed(1)}%`;
    const CAP_LABEL = { large: "Large", mid: "Mid", small: "Small", micro: "Micro" };
    body.innerHTML = rows.map(r => {
        const g = `https://www.google.com/search?q=${encodeURIComponent(r.name + " share price")}`;
        return `<tr>
            <td><a href="${g}" target="_blank" rel="noopener" class="company-link">${escapeHtml(r.name)}</a>
                <span style="color:#9ca3af;font-size:0.78rem"> ${escapeHtml(r.symbol)}${r.sme ? " · SME" : ""}${r.bse ? " · BSE" : ""}</span></td>
            <td style="text-align:right">${r.mcap_cr == null ? '<span style="color:#bbb">N/A</span>' : Math.round(r.mcap_cr).toLocaleString("en-IN")}</td>
            <td>${r.bucket ? CAP_LABEL[r.bucket] : '<span style="color:#ccc">—</span>'}</td>
            <td style="text-align:right">${r.close.toLocaleString("en-IN")}</td>
            <td style="text-align:right">${pctCell(r.pct_1d)}</td>
            <td style="text-align:right">${pctCell(r.pct_7d)}</td>
            <td style="text-align:right">${pctCell(r.rs)}</td>
            <td style="text-align:right">${pctCell(r.pct_3m)}</td>
            <td style="text-align:right">${pctCell(r.rs_3m)}</td>
            <td style="text-align:right">${hiCell(r.from_hi)}</td>
            <td>${r.adj ? '<span class="dsc-badge dsc-b-pend">split/bonus adj</span>' : ""}</td>
        </tr>`;
    }).join("");
}

function sortRelStrength(col) {
    if (rsSort.col === col) rsSort.dir = rsSort.dir === "asc" ? "desc" : "asc";
    else rsSort = { col, dir: col === "name" ? "asc" : "desc" };
    renderRelStrength();
}

function exportRelStrength() {
    const rows = _rsFiltered();
    if (!rows.length) return;
    const CAP_LABEL = { large: "Large", mid: "Mid", small: "Small", micro: "Micro" };
    const data = rows.map(r => ({
        Company: r.name, Symbol: r.symbol,
        Exchange: r.bse ? "BSE" : "NSE", SME: r.sme ? "Yes" : "No",
        "MCap (Cr)": r.mcap_cr == null ? "" : Math.round(r.mcap_cr),
        Cap: r.bucket ? CAP_LABEL[r.bucket] : "",
        "Close (Rs)": r.close,
        "1D Change %": r.pct_1d == null ? "" : r.pct_1d,
        "7D Change %": r.pct_7d,
        [`RS 7D vs ${rsMeta.benchmark || "Nifty 500"}`]: r.rs == null ? "" : r.rs,
        "3M Change %": r.pct_3m == null ? "" : r.pct_3m,
        [`RS 3M vs ${rsMeta.benchmark || "Nifty 500"}`]: r.rs_3m == null ? "" : r.rs_3m,
        "From 52W High %": r.from_hi == null ? "" : r.from_hi,
        Note: r.adj ? "split/bonus adjusted" : "",
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Rel Strength");
    XLSX.writeFile(wb, "rel_strength_7d.xlsx");
}

// ─── US Movers (thematic idea generation) ────────────────────────────────────
let usMoversLoaded = false;
let allUsMovers = [];
let umMeta = {};
let umSort = { col: "pct_6m", dir: "desc" };

async function fetchUsMovers() {
    const status = document.getElementById("umStatus");
    if (status) { status.textContent = "Loading US movers..."; status.className = "status loading"; }
    try {
        const r = await fetch("https://raw.githubusercontent.com/canctiwari-sketch/BSEAnnouncementsTracker/main/data/us_movers.json?t=" + Date.now());
        if (!r.ok) throw new Error("HTTP " + r.status);
        const data = await r.json();
        allUsMovers = data.rows || [];
        umMeta = data;
        usMoversLoaded = true;
        const sectors = [...new Set(allUsMovers.map(x => x.sector))].sort();
        const sel = document.getElementById("umSector");
        if (sel) sel.innerHTML = '<option value="">All</option>' +
            sectors.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
        renderUsMovers();
    } catch (e) {
        if (status) { status.textContent = "Failed to load: " + e.message; status.className = "status error"; }
    }
}

// Industry dropdown is scoped to the chosen sector, and to industries that
// actually have a qualifying mover — otherwise it's a 200-entry wall.
function _umSyncIndustries(rowsAtThreshold) {
    const sel = document.getElementById("umIndustry");
    if (!sel) return;
    const cur = sel.value;
    const inds = [...new Set(rowsAtThreshold.map(x => x.industry))].sort();
    sel.innerHTML = '<option value="">All</option>' +
        inds.map(i => `<option value="${escapeHtml(i)}">${escapeHtml(i)}</option>`).join("");
    if (inds.includes(cur)) sel.value = cur;
}

function _umFiltered() {
    const minGain = parseFloat(document.getElementById("umMinGain")?.value);
    const sector = document.getElementById("umSector")?.value || "";
    const industry = document.getElementById("umIndustry")?.value || "";
    const minMcap = parseFloat(document.getElementById("umMinMcap")?.value) || 0;
    const search = (document.getElementById("umSearch")?.value || "").toLowerCase();
    return allUsMovers.filter(r => {
        if (!isNaN(minGain) && r.pct_6m < minGain) return false;
        if (sector && r.sector !== sector) return false;
        if (industry && r.industry !== industry) return false;
        if (minMcap && r.mcap_usd < minMcap * 1e6) return false;
        if (search && !(`${r.name} ${r.symbol}`).toLowerCase().includes(search)) return false;
        return true;
    });
}

function umPickTheme(ind) {
    const sel = document.getElementById("umIndustry");
    if (!sel) return;
    // industry options are threshold-scoped; make sure the pick survives
    if (![...sel.options].some(o => o.value === ind)) {
        sel.innerHTML += `<option value="${escapeHtml(ind)}">${escapeHtml(ind)}</option>`;
    }
    sel.value = sel.value === ind ? "" : ind;   // click again to clear
    renderUsMovers();
}

function renderUsMovers() {
    const body = document.getElementById("umBody");
    if (!body) return;
    const minGain = parseFloat(document.getElementById("umMinGain")?.value);
    const sectorSel = document.getElementById("umSector")?.value || "";

    // Themes: industries with 2+ names clearing the threshold. One ticker up
    // 60% is noise; several in one industry is a theme worth chasing in India.
    const atTh = allUsMovers.filter(r =>
        (isNaN(minGain) || r.pct_6m >= minGain) && (!sectorSel || r.sector === sectorSel));
    _umSyncIndustries(atTh);
    const byInd = {};
    atTh.forEach(r => (byInd[r.industry] = byInd[r.industry] || []).push(r));
    const themes = Object.entries(byInd).filter(([, g]) => g.length >= 2)
        .map(([ind, g]) => ({ ind, n: g.length,
            med: g.map(x => x.pct_6m).sort((a, b) => a - b)[Math.floor(g.length / 2)] }))
        .sort((a, b) => b.n - a.n || b.med - a.med).slice(0, 12);
    const curInd = document.getElementById("umIndustry")?.value || "";
    const themeEl = document.getElementById("umThemes");
    if (themeEl) {
        themeEl.innerHTML = themes.length
            ? `<div class="um-themes-label">Hot themes — industries with 2+ names up ${isNaN(minGain) ? 0 : minGain}%+ (click to filter)</div>` +
              themes.map(t => `<button class="um-chip${t.ind === curInd ? " um-chip-on" : ""}" onclick="umPickTheme('${t.ind.replace(/'/g, "\\'")}')">${escapeHtml(t.ind)} <b>${t.n}</b> <span>+${Math.round(t.med)}%</span></button>`).join("")
            : "";
    }

    const rows = _umFiltered();
    const dir = umSort.dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
        let x = a[umSort.col], y = b[umSort.col];
        if (x == null) return 1;
        if (y == null) return -1;
        if (typeof x === "string") { x = x.toLowerCase(); y = (y || "").toLowerCase(); }
        return x < y ? -dir : x > y ? dir : 0;
    });

    const status = document.getElementById("umStatus");
    if (status) {
        const asOf = (umMeta.generated_at || "").slice(0, 10);
        status.textContent = `${rows.length} US stocks · screened ${umMeta.rows ? umMeta.rows.length : 0} names` +
            (asOf ? ` · as of ${asOf}` : "");
        status.className = "status";
    }
    if (!rows.length) {
        body.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:24px;color:#999">No matches — try lowering the gain threshold.</td></tr>';
        return;
    }
    const pct = v => v == null ? '<span style="color:#bbb">—</span>'
        : `<span style="color:${v >= 0 ? "#065f46" : "#b91c1c"};font-weight:600">${v > 0 ? "+" : ""}${v.toFixed(1)}%</span>`;
    const mc = v => v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : `$${Math.round(v / 1e6)}M`;
    body.innerHTML = rows.map(r => {
        // Direct stockanalysis.com page — its URLs are ticker-predictable, so
        // this lands on the analysis page in one click rather than via search.
        const g = `https://stockanalysis.com/stocks/${encodeURIComponent(r.symbol.toLowerCase())}/`;
        return `<tr>
            <td><a href="${g}" target="_blank" rel="noopener" class="company-link">${escapeHtml(r.name.replace(/ Common Stock$/i, ""))}</a>
                <span style="color:#9ca3af;font-size:0.78rem"> ${escapeHtml(r.symbol)}</span>${r.split ? ' <span class="um-split" title="Stock split during this window — return is split-adjusted, worth an eyeball">split</span>' : ""}</td>
            <td style="font-size:0.82rem;color:#555">${escapeHtml(r.industry)}</td>
            <td style="text-align:right">${mc(r.mcap_usd)}</td>
            <td style="text-align:right">${r.close.toLocaleString("en-US")}</td>
            <td style="text-align:right">${pct(r.pct_1m)}</td>
            <td style="text-align:right">${pct(r.pct_3m)}</td>
            <td style="text-align:right">${pct(r.pct_6m)}</td>
        </tr>`;
    }).join("");
}

function sortUsMovers(col) {
    if (umSort.col === col) umSort.dir = umSort.dir === "asc" ? "desc" : "asc";
    else umSort = { col, dir: (col === "name" || col === "industry") ? "asc" : "desc" };
    renderUsMovers();
}

function clearUsMovers() {
    ["umSector", "umIndustry", "umMinMcap", "umSearch"].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = "";
    });
    const g = document.getElementById("umMinGain"); if (g) g.value = 50;
    renderUsMovers();
}

function exportUsMovers() {
    const rows = _umFiltered();
    if (!rows.length) return;
    const data = rows.map(r => ({
        Company: r.name, Ticker: r.symbol, Sector: r.sector, Industry: r.industry,
        "MCap ($M)": Math.round(r.mcap_usd / 1e6), "Price ($)": r.close,
        "1M %": r.pct_1m, "3M %": r.pct_3m, "6M %": r.pct_6m,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "US Movers");
    XLSX.writeFile(wb, "us_movers.xlsx");
}

// ─── Interviews ──────────────────────────────────────────────────────────────
async function fetchInterviews() {
    const status = document.getElementById("ivStatus");
    if (status) { status.textContent = "Loading interviews..."; status.className = "status loading"; }
    try {
        const r = await fetch("https://raw.githubusercontent.com/canctiwari-sketch/BSEAnnouncementsTracker/main/data/interviews.json?t=" + Date.now());
        if (!r.ok) throw new Error("HTTP " + r.status);
        const data = await r.json();
        allInterviews = data.interviews || [];
        interviewsLoaded = true;
        // Populate channel filter
        const channels = [...new Set(allInterviews.map(i => i.channel))].sort();
        const sel = document.getElementById("ivChannel");
        if (sel) {
            sel.innerHTML = '<option value="">All</option>' + channels.map(c => `<option value="${c}">${c}</option>`).join("");
        }
        renderInterviews();
    } catch (e) {
        if (status) { status.textContent = "Failed to load interviews: " + e.message; status.className = "status error"; }
    }
}

function renderInterviews() {
    const list = document.getElementById("ivList");
    const status = document.getElementById("ivStatus");
    if (!list) return;
    const q = (document.getElementById("ivSearch")?.value || "").toLowerCase();
    const ch = document.getElementById("ivChannel")?.value || "";
    const lang = document.getElementById("ivLang")?.value || "";
    const from = document.getElementById("ivFrom")?.value || "";
    const to = document.getElementById("ivTo")?.value || "";

    const filtered = allInterviews.filter(iv => {
        if (ch && iv.channel !== ch) return false;
        if (lang && iv.language !== lang) return false;
        if (q) {
            const hay = `${iv.title} ${iv.company} ${iv.channel}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        if (from || to) {
            const d = (iv.published || "").slice(0, 10);
            if (from && d < from) return false;
            if (to && d > to) return false;
        }
        return true;
    });

    if (status) {
        status.textContent = `Showing ${filtered.length} of ${allInterviews.length} interviews`;
        status.className = "status";
    }
    if (!filtered.length) {
        list.innerHTML = '<div style="padding:32px;text-align:center;color:#888">No interviews match the filters.</div>';
        return;
    }
    const fmtDate = (s) => {
        const d = new Date(s);
        if (isNaN(d)) return (s || "").slice(0, 10);
        return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    };
    list.innerHTML = filtered.slice(0, 200).map(iv => {
        const screenerHref = `https://www.google.com/search?q=${encodeURIComponent(iv.company + " screener.in")}`;
        const langCls = iv.language === "Hindi" ? "iv-lang-hi" : "iv-lang-en";
        return `<div class="iv-card">
            <a class="iv-thumb-wrap" href="${iv.url}" target="_blank" rel="noopener" title="${iv.title.replace(/"/g, '&quot;')}">
                <img class="iv-thumb" src="${iv.thumbnail}" alt="" loading="lazy">
                <span class="iv-play">▶</span>
                <span class="iv-lang-badge ${langCls}">${iv.language}</span>
            </a>
            <div class="iv-body">
                <a class="iv-company" href="${screenerHref}" target="_blank" rel="noopener">${iv.company}</a>
                <a class="iv-title" href="${iv.url}" target="_blank" rel="noopener">${iv.title}</a>
                <div class="iv-foot">
                    <span class="iv-channel">${iv.channel}</span>
                    <span class="iv-date">${fmtDate(iv.published)}</span>
                </div>
            </div>
        </div>`;
    }).join("");
}

function clearInterviewFilters() {
    ["ivSearch", "ivChannel", "ivLang", "ivFrom", "ivTo"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });
    renderInterviews();
}

// ─── Load ─────────────────────────────────────────────────────────────────────
async function fetchInsiderData() {
    setInsiderStatus("Loading insider trades...", "loading");
    try {
        const r = await fetch("https://raw.githubusercontent.com/canctiwari-sketch/BSEAnnouncementsTracker/main/data/insider.json?t=" + Date.now());
        if (!r.ok) throw new Error("HTTP " + r.status);
        const data = await r.json();
        allInsiderTrades = data.trades || [];
        insiderLoaded = true;
        const updated = data.last_updated ? new Date(data.last_updated + "Z") : null;
        const updStr = updated ? updated.toLocaleString("en-IN") : "unknown";
        setInsiderStatus(allInsiderTrades.length.toLocaleString() + " trades \u2014 Last updated: " + updStr);
        showInsiderStaleWarning(data.newest_trade);
        populateInsiderPeriods();
        populateInsiderModes();
        setInsiderDefaults();
        applyInsiderFilter();
    } catch (e) {
        setInsiderStatus("Error loading insider data: " + e.message, "error");
    }
}

// The exchanges have changed their insider feeds without notice before, leaving
// this tab quietly out of date. Say so on the page when trades stop arriving.
function showInsiderStaleWarning(newest) {
    const el = document.getElementById("insiderStale");
    const age = newest ? Math.floor((Date.now() - new Date(newest + "T00:00:00")) / 86400000) : null;
    el.style.display = age !== null && age > 6 ? "" : "none";
    el.textContent = `⚠️ No new insider trades for ${age} days (latest: ${newest}). The data source may have stopped working.`;
}

function populateInsiderPeriods() {
    const sel = document.getElementById("insiderPeriod");
    sel.innerHTML = "<option value='custom'>Custom Range</option>";
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const today = new Date();
    // Add last 18 months
    for (let i = 0; i < 18; i++) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        const val = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
        const label = months[d.getMonth()] + " " + d.getFullYear();
        sel.innerHTML += "<option value='month:" + val + "'>" + label + "</option>";
    }
    // Add last 3 years
    for (let y = today.getFullYear(); y >= today.getFullYear() - 2; y--) {
        sel.innerHTML += "<option value='year:" + y + "'>Year " + y + "</option>";
    }
}

// Every visit opens on the same view: promoter/insider BUYING in the open
// market over the last month, companies up to ₹30,000 Cr, both exchanges.
// Filters can still be changed on the page; they reset on the next visit.
// "Clear Filters" still clears everything (all types, all modes, no mcap cap).
function _insiderRangeLastMonth() {
    const to = new Date();
    const from = new Date(to);
    from.setMonth(from.getMonth() - 1);
    document.getElementById("insiderFrom").value = _ymdLocal(from);
    document.getElementById("insiderTo").value = _ymdLocal(to);
}

function setInsiderDefaults() {
    _insiderRangeLastMonth();
    document.getElementById("insiderTxn").value = "Buy";
    document.getElementById("insiderCategory").value = "";
    const modeSel = document.getElementById("insiderMode");
    modeSel.value = "Market Purchase";
    if (modeSel.selectedIndex < 0) modeSel.value = "";   // mode absent from the data → All
    document.getElementById("insiderMcapMax").value = "30000";
    document.getElementById("insiderExchange").value = "";
}

function onInsiderPeriodChange() {
    const val = document.getElementById("insiderPeriod").value;
    const customRange = document.getElementById("insiderCustomRange");
    if (val === "custom") {
        customRange.style.display = "";
    } else {
        customRange.style.display = "none";
        // Auto-switch to Aggregate when month/year selected
        document.getElementById("insiderView").value = "aggregate";
    }
    applyInsiderFilter();
}

function populateInsiderModes() {
    const modes = [...new Set(allInsiderTrades.map(t => t.mode).filter(Boolean))].sort();
    const sel = document.getElementById("insiderMode");
    sel.innerHTML = "<option value=''>All</option>";
    modes.forEach(m => {
        const o = document.createElement("option");
        o.value = m; o.textContent = m; sel.appendChild(o);
    });
}

function setInsiderStatus(msg, type) {
    const el = document.getElementById("insiderStatus");
    el.textContent = msg;
    el.className = "status" + (type ? " status-" + type : "");
}

// ─── Filter ───────────────────────────────────────────────────────────────────
function applyInsiderFilter() {
    const period  = document.getElementById("insiderPeriod").value;
    let from, to;
    if (period === "custom") {
        from = document.getElementById("insiderFrom").value;
        to   = document.getElementById("insiderTo").value;
    } else if (period.startsWith("month:")) {
        const ym = period.slice(6); // "YYYY-MM"
        const [y, m] = ym.split("-").map(Number);
        from = ym + "-01";
        const lastDay = new Date(y, m, 0).getDate();
        to   = ym + "-" + String(lastDay).padStart(2, "0");
    } else if (period.startsWith("year:")) {
        const y = period.slice(5);
        from = y + "-01-01";
        to   = y + "-12-31";
    }

    const txn    = document.getElementById("insiderTxn").value;
    const cat    = document.getElementById("insiderCategory").value;
    const mode   = document.getElementById("insiderMode").value;
    const minVal = parseFloat(document.getElementById("insiderMinVal").value) || 0;
    const mcapMin = parseFloat(document.getElementById("insiderMcapMin").value) || 0;
    const mcapMax = parseFloat(document.getElementById("insiderMcapMax").value) || 0;
    const exch   = document.getElementById("insiderExchange").value;
    const q      = document.getElementById("insiderSearch").value.trim().toLowerCase();
    const view   = document.getElementById("insiderView").value;

    insiderFiltered = allInsiderTrades.filter(t => {
        if (from && t.date < from) return false;
        if (to   && t.date > to)   return false;
        if (txn  && t.txn_type !== txn) return false;
        if (cat  && t.category !== cat) return false;
        if (mode && t.mode !== mode) return false;
        if (minVal && (t.value_cr || 0) < minVal) return false;
        if (exch && t.exchange !== exch) return false;
        if (mcapMin || mcapMax) {
            const mc = t.market_cap ? t.market_cap / 1e7 : null;
            if (mc === null) return false; // exclude N/A when mcap filter is active
            if (mcapMin && mc < mcapMin) return false;
            if (mcapMax && mc > mcapMax) return false;
        }
        if (q) {
            const hay = ((t.company || "") + " " + (t.person || "") + " " + (t.nse_symbol || "") + " " + (t.scrip_code || "")).toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (view === "aggregate") {
        document.getElementById("insiderResults").style.display = "none";
        document.getElementById("insiderPagination").style.display = "none";
        document.getElementById("insiderAggResults").style.display = "";
        renderAggregateTable();
        setInsiderStatus(insiderFiltered.length.toLocaleString() + " trades aggregated");
    } else {
        document.getElementById("insiderAggResults").style.display = "none";
        document.getElementById("insiderResults").style.display = "";
        insiderFiltered.sort((a, b) => {
            let av = a[insiderSort.col] != null ? a[insiderSort.col] : "";
            let bv = b[insiderSort.col] != null ? b[insiderSort.col] : "";
            if (typeof av === "string") av = av.toLowerCase();
            if (typeof bv === "string") bv = bv.toLowerCase();
            if (av < bv) return insiderSort.dir === "asc" ? -1 : 1;
            if (av > bv) return insiderSort.dir === "asc" ? 1 : -1;
            return 0;
        });
        insiderPage = 1;
        renderInsiderTable();
        setInsiderStatus(insiderFiltered.length.toLocaleString() + " trades shown");
    }
}

function clearInsiderFilters() {
    document.getElementById("insiderPeriod").value = "custom";
    document.getElementById("insiderCustomRange").style.display = "";
    document.getElementById("insiderView").value = "trades";
    _insiderRangeLastMonth();
    ["insiderTxn","insiderCategory","insiderMode","insiderExchange"].forEach(id => document.getElementById(id).value = "");
    ["insiderMinVal","insiderMcapMin","insiderMcapMax","insiderSearch"].forEach(id => document.getElementById(id).value = "");
    applyInsiderFilter();
}

// ─── Sort (Trades) ────────────────────────────────────────────────────────────
function sortInsiderBy(col) {
    insiderSort.dir = insiderSort.col === col && insiderSort.dir === "desc" ? "asc" : "desc";
    insiderSort.col = col;
    document.querySelectorAll(".sort-arrow[data-icol]").forEach(el => {
        el.textContent = el.dataset.icol === col ? (insiderSort.dir === "asc" ? " \u25b2" : " \u25bc") : "";
    });
    insiderPage = 1;
    applyInsiderFilter();
}

// ─── Sort (Aggregate) ─────────────────────────────────────────────────────────
function sortAggBy(col) {
    aggSort.dir = aggSort.col === col && aggSort.dir === "desc" ? "asc" : "desc";
    aggSort.col = col;
    renderAggregateTable();
}

// ─── Render Trades ────────────────────────────────────────────────────────────
function renderInsiderTable() {
    const tbody = document.getElementById("insiderBody");
    const total = insiderFiltered.length;
    const totalPages = Math.max(1, Math.ceil(total / INSIDER_PAGE_SIZE));
    insiderPage = Math.min(insiderPage, totalPages);
    const start = (insiderPage - 1) * INSIDER_PAGE_SIZE;
    const items = insiderFiltered.slice(start, start + INSIDER_PAGE_SIZE);

    if (!items.length) {
        tbody.innerHTML = "<tr><td colspan='12' style='text-align:center;padding:32px;color:#888'>No trades found</td></tr>";
        document.getElementById("insiderPagination").style.display = "none";
        return;
    }

    tbody.innerHTML = items.map(t => {
        const txnCls = t.txn_type === "Buy" ? "it-buy" : t.txn_type === "Sell" ? "it-sell" : "it-other";
        const catCls = {Promoter:"it-promoter",Director:"it-director",KMP:"it-kmp"}[t.category] || "it-other-cat";
        const qty   = t.qty   ? t.qty.toLocaleString("en-IN") : "\u2014";
        const price = t.price ? "\u20b9" + t.price.toLocaleString("en-IN", {maximumFractionDigits:2}) : "\u2014";
        const val   = t.value_cr ? t.value_cr.toLocaleString("en-IN", {maximumFractionDigits:2}) : "\u2014";
        const bpct  = t.before_pct ? t.before_pct + "%" : "\u2014";
        const apct  = t.after_pct  ? t.after_pct  + "%" : "\u2014";
        const sym   = t.nse_symbol ? "<span class='ann-exch nse'>" + escapeHtml(t.nse_symbol) + "</span>"
                    : t.scrip_code ? "<span class='ann-exch bse'>" + escapeHtml(t.scrip_code) + "</span>" : "";
        const exBadge = "<span class='ann-exch " + t.exchange.toLowerCase() + "'>" + t.exchange + "</span>";
        const mcapCr = t.market_cap ? t.market_cap / 1e7 : null;
        const mcapCls = !mcapCr ? "mcap-na" : mcapCr >= 20000 ? "mcap-large" : mcapCr >= 5000 ? "mcap-mid" : "mcap-small";
        const mcapTxt = t.market_cap_fmt || "N/A";
        // it-c-* classes only drive the phone card layout (style.css); desktop
        // rendering is unchanged. it-c-nil marks empty cells so the card hides them.
        const nil = v => v === "\u2014" ? " it-c-nil" : "";
        return "<tr>"
            + "<td class='it-c-date' style='white-space:nowrap'>" + escapeHtml(t.date) + "</td>"
            + "<td class='it-c-co'><a href='" + screenerLink(t.company) + "' target='_blank' class='company-link'><strong>" + escapeHtml(t.company) + "</strong></a><br><small>" + sym + exBadge + "</small></td>"
            + "<td class='it-c-mcap " + mcapCls + "' style='text-align:right;font-weight:500'>" + mcapTxt + "</td>"
            + "<td class='it-c-person'>" + escapeHtml(t.person) + "</td>"
            + "<td class='it-c-cat'><span class='it-badge " + catCls + "'>" + escapeHtml(t.category) + "</span></td>"
            + "<td class='it-c-txn'><span class='it-badge " + txnCls + "'>" + escapeHtml(t.txn_type) + "</span></td>"
            + "<td class='it-c-mode'><small>" + escapeHtml(t.mode || "\u2014") + "</small></td>"
            + "<td class='it-c-qty" + nil(qty) + "' style='text-align:right'>" + qty + "</td>"
            + "<td class='it-c-price" + nil(price) + "' style='text-align:right'>" + price + "</td>"
            + "<td class='it-c-val" + nil(val) + "' style='text-align:right;font-weight:600'>" + val + "</td>"
            + "<td class='it-c-bpct" + nil(bpct) + "' style='text-align:right;color:#888'>" + bpct + "</td>"
            + "<td class='it-c-apct" + nil(apct) + "' style='text-align:right;color:#888'>" + apct + "</td>"
            + "</tr>";
    }).join("");

    const pg = document.getElementById("insiderPagination");
    if (totalPages > 1) {
        pg.style.display = "flex";
        document.getElementById("insiderPageNum").textContent = "Page " + insiderPage + " of " + totalPages;
        document.getElementById("insiderPrevBtn").disabled = insiderPage <= 1;
        document.getElementById("insiderFirstBtn").disabled = insiderPage <= 1;
        document.getElementById("insiderNextBtn").disabled = insiderPage >= totalPages;
        document.getElementById("insiderLastBtn").disabled = insiderPage >= totalPages;
        const jump = document.getElementById("insiderPageJump");
        jump.max = totalPages; jump.placeholder = totalPages;
        document.getElementById("insiderPageInfo").textContent =
            (start + 1) + "\u2013" + Math.min(start + INSIDER_PAGE_SIZE, total) + " of " + total.toLocaleString();
    } else {
        pg.style.display = "none";
    }
}

// ─── Aggregate helpers ────────────────────────────────────────────────────────
function _aggSort(rows) {
    const col = aggSort.col;
    const dir = aggSort.dir;
    return rows.sort((a, b) => {
        let av = a[col] != null ? a[col] : (typeof a[col] === "string" ? "" : 0);
        let bv = b[col] != null ? b[col] : (typeof b[col] === "string" ? "" : 0);
        if (typeof av === "string") { av = av.toLowerCase(); bv = (bv + "").toLowerCase(); }
        if (av < bv) return dir === "asc" ? -1 : 1;
        if (av > bv) return dir === "asc" ? 1 : -1;
        return 0;
    });
}

function _aggTh(col, label, align) {
    const arrow = aggSort.col === col ? (aggSort.dir === "asc" ? " \u25b2" : " \u25bc") : "";
    const st = align ? ` style="text-align:${align}"` : "";
    return `<th class="sortable"${st} onclick="sortAggBy('${col}')">${label}${arrow}</th>`;
}

function _aggCompanyCell(r) {
    const sym = r.nse_symbol ? `<span class='ann-exch nse'>${escapeHtml(r.nse_symbol)}</span>`
              : r.scrip_code ? `<span class='ann-exch bse'>${escapeHtml(r.scrip_code)}</span>` : "";
    return `<td><a href='${screenerLink(r.company)}' target='_blank' class='company-link'><strong>${escapeHtml(r.company)}</strong></a><br><small>${sym}</small></td>`;
}

function _aggMcapCell(r) {
    const cr = r.market_cap ? r.market_cap / 1e7 : null;
    const cls = !cr ? "mcap-na" : cr >= 20000 ? "mcap-large" : cr >= 5000 ? "mcap-mid" : "mcap-small";
    return `<td class="${cls}" style="text-align:right;font-weight:500">${r.market_cap_fmt || "N/A"}</td>`;
}

// ─── Render Aggregate ─────────────────────────────────────────────────────────
function _normCompany(name) {
    // Group "Limited"/"Ltd"/"Pvt" etc as same company across exchanges
    return (name || "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/[.,]/g, "")
        .replace(/\b(limited|ltd|pvt|private|corporation|corp|inc|co)\b/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function renderAggregateTable() {
    const isMarket = t => /^market/i.test(t.mode || "");
    const isPref   = t => /preferential|allotment/i.test(t.mode || "");

    // ── Section 1: Market Net (buy - sell per company) ──
    const mMap = {};
    insiderFiltered.filter(isMarket).forEach(t => {
        const k = _normCompany(t.company);
        if (!mMap[k]) mMap[k] = {
            company: t.company, market_cap: null, market_cap_fmt: "N/A",
            nse_symbol: t.nse_symbol, scrip_code: t.scrip_code,
            buy_qty: 0, sell_qty: 0, buy_value: 0, sell_value: 0,
            buy_rs: 0, buy_trades: 0, sell_trades: 0,
        };
        const r = mMap[k];
        // Prefer the version with market cap (NSE often has it, BSE sometimes doesn't)
        if (t.market_cap && !r.market_cap) {
            r.market_cap = t.market_cap;
            r.market_cap_fmt = t.market_cap_fmt;
            r.company = t.company;  // also use the better-named version
            r.nse_symbol = t.nse_symbol || r.nse_symbol;
            r.scrip_code = t.scrip_code || r.scrip_code;
        }
        if ((t.txn_type || "").toLowerCase() === "sell") {
            r.sell_qty += t.qty || 0; r.sell_value += t.value_cr || 0; r.sell_trades++;
        } else {
            r.buy_qty += t.qty || 0; r.buy_value += t.value_cr || 0;
            r.buy_rs += (t.price || 0) * (t.qty || 0); r.buy_trades++;
        }
    });
    let mRows = _aggSort(Object.values(mMap).map(r => ({
        ...r,
        net_qty:   r.buy_qty - r.sell_qty,
        net_value: +((r.buy_value - r.sell_value).toFixed(2)),
        avg_price: r.buy_qty > 0 ? Math.round(r.buy_rs / r.buy_qty) : 0,
        trades:    r.buy_trades + r.sell_trades,
        // expose for sort keys used by agg
        total_value: +((r.buy_value - r.sell_value).toFixed(2)),
        total_qty:   r.buy_qty - r.sell_qty,
        market_cap:  r.market_cap || 0,
    })));

    // ── Section 2: Preferential per company ──
    const pMap = {};
    insiderFiltered.filter(isPref).forEach(t => {
        const k = _normCompany(t.company);
        if (!pMap[k]) pMap[k] = {
            company: t.company, market_cap: null, market_cap_fmt: "N/A",
            nse_symbol: t.nse_symbol, scrip_code: t.scrip_code,
            trades: 0, total_qty: 0, total_value: 0, total_rs: 0,
        };
        const r = pMap[k];
        if (t.market_cap && !r.market_cap) {
            r.market_cap = t.market_cap;
            r.market_cap_fmt = t.market_cap_fmt;
            r.company = t.company;
            r.nse_symbol = t.nse_symbol || r.nse_symbol;
            r.scrip_code = t.scrip_code || r.scrip_code;
        }
        r.trades++; r.total_qty += t.qty || 0; r.total_value += t.value_cr || 0;
        r.total_rs += (t.price || 0) * (t.qty || 0);
    });
    let pRows = _aggSort(Object.values(pMap).map(r => ({
        ...r,
        avg_price: r.total_qty > 0 ? Math.round(r.total_rs / r.total_qty) : 0,
        market_cap: r.market_cap || 0,
    })));

    const container = document.getElementById("insiderAggResults");
    container.innerHTML = _buildMarketSection(mRows) + _buildPrefSection(pRows);
}

function _buildMarketSection(rows) {
    let html = `<div class="agg-section">
        <div class="agg-section-title">📈 Market Transactions &mdash; Net Position</div>
        <table class="agg-table"><thead><tr>
            ${_aggTh("company","Company")}
            ${_aggTh("market_cap","MCap","right")}
            <th style="text-align:right">Buy Qty</th>
            <th style="text-align:right">Sell Qty</th>
            ${_aggTh("net_qty","Net Qty","right")}
            ${_aggTh("avg_price","Avg Buy Price","right")}
            ${_aggTh("net_value","Net Value (Cr)","right")}
        </tr></thead><tbody>`;

    if (!rows.length) {
        html += `<tr><td colspan="7" style="text-align:center;padding:24px;color:#aaa">No market transactions in this period</td></tr>`;
    } else {
        rows.forEach(r => {
            const nqCls = r.net_qty >= 0 ? "agg-pos" : "agg-neg";
            const nvCls = r.net_value >= 0 ? "agg-pos" : "agg-neg";
            const nqStr = (r.net_qty >= 0 ? "+" : "") + r.net_qty.toLocaleString("en-IN");
            const nvStr = (r.net_value >= 0 ? "+" : "") + r.net_value.toLocaleString("en-IN", {maximumFractionDigits:2});
            const avgStr = r.avg_price > 0 ? "\u20b9" + r.avg_price.toLocaleString("en-IN") : "\u2014";
            html += "<tr>"
                + _aggCompanyCell(r) + _aggMcapCell(r)
                + `<td style="text-align:right;color:#555">${r.buy_qty.toLocaleString("en-IN")}</td>`
                + `<td style="text-align:right;color:#555">${r.sell_qty.toLocaleString("en-IN")}</td>`
                + `<td class="${nqCls}" style="text-align:right;font-weight:600">${nqStr}</td>`
                + `<td style="text-align:right">${avgStr}</td>`
                + `<td class="${nvCls}" style="text-align:right;font-weight:700">${nvStr}</td>`
                + "</tr>";
        });
    }
    return html + "</tbody></table></div>";
}

function _buildPrefSection(rows) {
    let html = `<div class="agg-section">
        <div class="agg-section-title">🏦 Preferential Allotments</div>
        <table class="agg-table"><thead><tr>
            ${_aggTh("company","Company")}
            ${_aggTh("market_cap","MCap","right")}
            <th style="text-align:right">Trades</th>
            ${_aggTh("total_qty","Total Qty","right")}
            ${_aggTh("avg_price","Avg Price","right")}
            ${_aggTh("total_value","Total Value (Cr)","right")}
        </tr></thead><tbody>`;

    if (!rows.length) {
        html += `<tr><td colspan="6" style="text-align:center;padding:24px;color:#aaa">No preferential allotments in this period</td></tr>`;
    } else {
        rows.forEach(r => {
            const avgStr = r.avg_price > 0 ? "\u20b9" + r.avg_price.toLocaleString("en-IN") : "\u2014";
            html += "<tr>"
                + _aggCompanyCell(r) + _aggMcapCell(r)
                + `<td style="text-align:right">${r.trades}</td>`
                + `<td style="text-align:right">${r.total_qty.toLocaleString("en-IN")}</td>`
                + `<td style="text-align:right">${avgStr}</td>`
                + `<td style="text-align:right;font-weight:700">${r.total_value.toLocaleString("en-IN", {maximumFractionDigits:2})}</td>`
                + "</tr>";
        });
    }
    return html + "</tbody></table></div>";
}

function insiderPrevPage() { if (insiderPage > 1) { insiderPage--; renderInsiderTable(); window.scrollTo(0,0); } }
function insiderNextPage() { insiderPage++; renderInsiderTable(); window.scrollTo(0,0); }
function insiderFirstPage() { insiderPage = 1; renderInsiderTable(); window.scrollTo(0,0); }
function insiderLastPage() {
    const total = (window.insiderFiltered || []).length;
    insiderPage = Math.max(1, Math.ceil(total / INSIDER_PAGE_SIZE));
    renderInsiderTable(); window.scrollTo(0,0);
}
function insiderGoToPage(n) {
    n = parseInt(n, 10);
    const total = (window.insiderFiltered || []).length;
    const totalPages = Math.max(1, Math.ceil(total / INSIDER_PAGE_SIZE));
    if (n >= 1 && n <= totalPages) { insiderPage = n; renderInsiderTable(); window.scrollTo(0,0); }
}

// ─── Export ───────────────────────────────────────────────────────────────────
function exportInsiderXLSX() {
    const view = document.getElementById("insiderView").value;
    if (view === "aggregate") {
        const isMarket = t => /^market/i.test(t.mode || "");
        const isPref   = t => /preferential|allotment/i.test(t.mode || "");

        // Market Net sheet
        const mMap = {};
        insiderFiltered.filter(isMarket).forEach(t => {
            const k = t.company || "";
            if (!mMap[k]) mMap[k] = { Company: t.company, MCap: t.market_cap_fmt||"N/A", "Buy Qty":0, "Sell Qty":0, "Net Qty":0, "Avg Buy Price":0, _buy_rs:0, "Net Value (Cr)":0 };
            const r = mMap[k];
            if ((t.txn_type||"").toLowerCase()==="sell") { r["Sell Qty"]+=t.qty||0; r["Net Value (Cr)"]-=t.value_cr||0; }
            else { r["Buy Qty"]+=t.qty||0; r["Net Value (Cr)"]+=t.value_cr||0; r._buy_rs+=(t.price||0)*(t.qty||0); }
        });
        const mRows = Object.values(mMap).map(r => {
            r["Net Qty"] = r["Buy Qty"] - r["Sell Qty"];
            r["Avg Buy Price"] = r["Buy Qty"] > 0 ? Math.round(r._buy_rs / r["Buy Qty"]) : 0;
            r["Net Value (Cr)"] = Math.round(r["Net Value (Cr)"] * 100) / 100;
            delete r._buy_rs; return r;
        });

        // Preferential sheet
        const pMap = {};
        insiderFiltered.filter(isPref).forEach(t => {
            const k = t.company || "";
            if (!pMap[k]) pMap[k] = { Company: t.company, MCap: t.market_cap_fmt||"N/A", Trades:0, "Total Qty":0, "Avg Price":0, _rs:0, "Total Value (Cr)":0 };
            const r = pMap[k]; r.Trades++; r["Total Qty"]+=t.qty||0; r["Total Value (Cr)"]+=t.value_cr||0; r._rs+=(t.price||0)*(t.qty||0);
        });
        const pRows = Object.values(pMap).map(r => {
            r["Avg Price"] = r["Total Qty"]>0 ? Math.round(r._rs/r["Total Qty"]) : 0;
            r["Total Value (Cr)"] = Math.round(r["Total Value (Cr)"]*100)/100;
            delete r._rs; return r;
        });

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mRows), "Market Net");
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pRows), "Preferential");
        XLSX.writeFile(wb, "insider_aggregate_" + new Date().toISOString().slice(0,10) + ".xlsx");
    } else {
        if (!insiderFiltered.length) return;
        const rows = insiderFiltered.map(t => ({
            Date: t.date, Company: t.company, MCap: t.market_cap_fmt, "Scrip/Symbol": t.nse_symbol || t.scrip_code,
            Exchange: t.exchange, Person: t.person, Category: t.category,
            "Txn Type": t.txn_type, Mode: t.mode, Quantity: t.qty,
            "Avg Price": t.price, "Value (Cr)": t.value_cr,
            "Before %": t.before_pct, "After %": t.after_pct,
        }));
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Insider Trades");
        XLSX.writeFile(wb, "insider_trades_" + new Date().toISOString().slice(0,10) + ".xlsx");
    }
}

/* ===================== Annual Reports tab =====================
   Forward-looking extracts mined from the annual reports of companies that
   hold no concalls and publish no investor presentations -- for those, the
   annual report is the only thing they say all year.

   Lazy-loaded like every other tab: nothing is fetched until the tab is
   opened, so the announcements feed is unaffected. Extracts live in their own
   array and never enter the allAnnouncements filter chain.

   Watchlist reuses the existing machinery -- getWatchlistKey() builds
   "{symbol}_{exchange}", and the feed ships symbol=<scrip code> and
   exchange="BSE", so a company starred here is the same entry as one starred
   from an announcement. */
let annualLoaded = false;
let annualData = [];
const AR_LABELS = { guidance: "Guidance", future_plans: "Future plans", kpis: "KPIs" };
const AR_HILITE = /(\d[\d,]*\.?\d*\s*(?:%|per\s?cent|crore|lakh|million|billion|bn|mn|GWh|MWh|kWh|MW|GW|MTPA|TPA|TCD)|FY\s?\d{2,4}|Q[1-4]\s?FY?\s?\d{2,4}|20[2-4]\d)/gi;

async function fetchAnnual() {
    const list = document.getElementById("arList");
    list.innerHTML = '<div class="muted">Loading annual reports...</div>';
    try {
        const r = await fetch("https://raw.githubusercontent.com/canctiwari-sketch/BSEAnnouncementsTracker/main/data/annual_reports.json?t=" + Date.now());
        const d = await r.json();
        annualData = d.companies || [];
        annualLoaded = true;
        renderAnnual();
    } catch (e) {
        list.innerHTML = '<div class="muted">Could not load annual report data.</div>';
    }
}

function arMark(text) {
    return escapeHtml(text).replace(AR_HILITE, '<b>$1</b>');
}

function renderAnnual() {
    const term = (document.getElementById("arSearch").value || "").trim().toLowerCase();
    const band = document.getElementById("arBand").value;
    const cat = document.getElementById("arCat").value;
    const sort = document.getElementById("arSort").value;
    const hideWl = document.getElementById("arHideWl").checked;

    let rows = annualData.slice();

    if (band) {
        const [lo, hi] = band.split(":");
        rows = rows.filter(c => {
            const cr = (c.market_cap || 0) / 1e7;
            return cr >= (+lo) && (hi === "" || cr < (+hi));
        });
    }
    if (cat) rows = rows.filter(c => c.hits.some(h => h.c.includes(cat)));
    if (hideWl) rows = rows.filter(c => !isInWatchlist(c));
    if (term) {
        rows = rows.filter(c =>
            (c.company || "").toLowerCase().includes(term) ||
            (c.symbol || "").toLowerCase().includes(term) ||
            c.hits.some(h => h.t.toLowerCase().includes(term)));
    }

    const cmp = {
        small: (a, b) => (a.market_cap || 0) - (b.market_cap || 0),
        large: (a, b) => (b.market_cap || 0) - (a.market_cap || 0),
        filed: (a, b) => (b.filed_on || "").localeCompare(a.filed_on || ""),
        hits: (a, b) => b.hits.length - a.hits.length,
        name: (a, b) => (a.company || "").localeCompare(b.company || ""),
    }[sort];
    rows.sort(cmp);

    window._arRows = rows;
    document.getElementById("arMeta").textContent =
        rows.length + " of " + annualData.length + " companies" +
        (cat ? " with " + AR_LABELS[cat].toLowerCase() : "");

    document.getElementById("arList").innerHTML = rows.map((c, i) => {
        const inWL = isInWatchlist(c);
        const buckets = ["guidance", "future_plans", "kpis"]
            .filter(k => !cat || k === cat)
            .map(k => {
                const hs = c.hits.filter(h => h.c.includes(k));
                if (!hs.length) return "";
                return `<div class="ar-bk"><h4 class="ar-${k}">${AR_LABELS[k]} <span>${hs.length}</span></h4>` +
                    hs.map(h => `<div class="ar-x">${arMark(h.t)}` +
                        `<a class="ar-pg" href="${escapeHtml(c.url)}#page=${h.p}" target="_blank" rel="noopener">p${h.p}</a></div>`).join("") +
                    `</div>`;
            }).join("");
        return `<div class="ar-co">
            <div class="ar-head">
              <a class="ar-name" href="https://www.google.com/search?q=${encodeURIComponent(c.company)}" target="_blank" rel="noopener">${escapeHtml(c.company)}</a>
              <button class="wl-add-btn ${inWL ? "wl-added" : ""}" onclick="arAddToWatchlist(${i})" title="${inWL ? "In watchlist" : "Add to watchlist"}">${inWL ? "&#10003;" : "+"}</button>
            </div>
            <div class="ar-meta"><code>${escapeHtml(c.symbol)}</code>
              <span>${escapeHtml(c.market_cap_fmt || "")}</span>
              ${c.filed_on ? `<span>filed ${escapeHtml(c.filed_on)}</span>` : ""}
              ${c.is_new ? `<span class="ar-new">new</span>` : ""}
              <span>${c.hits.length} extracts</span>
              <a href="${escapeHtml(c.url)}" target="_blank" rel="noopener">source PDF &#8599;</a>
            </div>${buckets}</div>`;
    }).join("") || '<div class="muted">Nothing matches that filter.</div>';
}

function arSummary(c, max = 400) {
    const ranked = c.hits.slice().sort((a, b) => {
        const w = h => (h.c.includes("guidance") ? 0 : h.c.includes("future_plans") ? 1 : 2);
        return w(a) - w(b) || b.c.length - a.c.length;
    });
    const out = [];
    for (const h of ranked) {
        if (out.join(" • ").length + h.t.length > max) break;
        out.push(h.t);
        if (out.length >= 3) break;
    }
    return (out.length ? out : ranked.slice(0, 1).map(h => h.t.slice(0, max))).join(" • ");
}

function arAddToWatchlist(i) {
    const c = window._arRows[i];
    if (!c) return;
    const key = getWatchlistKey(c);
    const note = {
        subject: "FY2026 Annual Report",
        category: "Annual Report",
        // Prefer genuine guidance for the note -- taking the first few extracts
        // in page order can land on related-party or regulatory boilerplate that
        // happened to match, which is useless in a watchlist.
        ai_summary: arSummary(c),
        date: c.filed_on || "",
        attachment: c.url || "",
        added_on: new Date().toISOString(),
        user_note: "",
    };
    if (watchlist[key]) {
        const dupe = watchlist[key].notes.some(n => n.date === note.date && n.subject === note.subject);
        if (!dupe) watchlist[key].notes.push(note);
        watchlist[key].market_cap = c.market_cap || watchlist[key].market_cap;
        watchlist[key].market_cap_fmt = c.market_cap_fmt || watchlist[key].market_cap_fmt;
    } else {
        watchlist[key] = {
            company: c.company || "Unknown",
            symbol: c.symbol || "",
            exchange: c.exchange || "BSE",
            market_cap: c.market_cap || null,
            market_cap_fmt: c.market_cap_fmt || "N/A",
            notes: [note],
        };
    }
    saveWatchlist();
    renderAnnual();
}
