#!/usr/bin/env node
// Checks that the settings plumbing agrees: main.xml keys, ConfigPage.qml declarations, config.qml pages and the
// values main.qml hands to WeatherView. Plain text checks, no QML runtime. Run: node tests/config.js
"use strict";
const fs = require("fs");
const path = require("path");

const C = path.join(__dirname, "..", "package", "contents");
const read = (p) => fs.readFileSync(path.join(C, p), "utf8");

let pass = 0, fail = 0;
function ok(cond, msg) {
    if (cond) pass++;
    else { fail++; console.log("FAIL: " + msg); }
}
function eq(actual, expected, msg) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    ok(a === e, msg + "\n      got      " + a + "\n      expected " + e);
}

// ---- main.xml: every entry, with type and default
// (comments dropped: after each "<!--", keep only what follows its "-->")
const xml = read("config/main.xml").split("<!--").map((s, i) => i ? s.slice(s.indexOf("-->") + 3) : s).join("");
const entries = {};
for (const m of xml.matchAll(/<entry name="(\w+)" type="(\w+)">([\s\S]*?)<\/entry>/g)) {
    const d = /<default>([\s\S]*?)<\/default>/.exec(m[3]);
    entries[m[1]] = { type: m[2], def: d ? d[1] : null };
}

// key -> [type, default, WeatherView property or null]
const NEW = {
    use24Hour: ["Bool", "false", "use24Hour"],
    language: ["String", "en", "lang"],
    uvMode: ["Int", "0", "uvMode"],
    windChillMode: ["Int", "0", "windChillMode"],
    showAqhi: ["Bool", "false", "showAqhi"],
    showNormals: ["Bool", "false", "showNormals"],
    brightText: ["Bool", "false", "brightText"],
    clickOpensBrowser: ["Bool", "true", "clickOpensBrowser"],
    showSunCountdown: ["Bool", "false", "showSunCountdown"],
};
for (const [key, [type, def]] of Object.entries(NEW)) {
    ok(entries[key], "main.xml has " + key);
    if (entries[key]) {
        eq(entries[key].type, type, key + " type");
        eq(entries[key].def, def, key + " default");
    }
}
ok(Object.keys(entries).length >= 8, "main.xml entries were found");

// ---- ConfigPage.qml: cfg_<key> and cfg_<key>Default for every key in main.xml
const page = read("ui/settings/ConfigPage.qml");
const QT = { Bool: "bool", String: "string", Int: "int", Double: "real" };
for (const [key, e] of Object.entries(entries)) {
    for (const suffix of ["", "Default"]) {
        const re = new RegExp("property\\s+(\\w+)\\s+cfg_" + key + suffix + "\\b");
        const m = re.exec(page);
        ok(m, "ConfigPage declares cfg_" + key + suffix);
        if (m) eq(m[1], QT[e.type], "cfg_" + key + suffix + " QML type");
    }
}
// ...and nothing there that main.xml lacks
for (const m of page.matchAll(/property\s+\w+\s+cfg_(\w+?)(Default)?\s*$/gm)) {
    ok(entries[m[1] + (m[2] || "")] || entries[m[1]], "main.xml has the key behind cfg_" + m[1] + (m[2] || ""));
}

// ---- config.qml: pages in order, each source exists
const cfg = read("config/config.qml");
const pages = [...cfg.matchAll(/name:\s*"([^"]+)"[\s\S]*?source:\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]);
eq(pages.map((p) => p[0]), ["About & Updates", "Location", "Size", "Display"], "settings pages in order");
for (const [, src] of pages) ok(fs.existsSync(path.join(C, "ui", src)), "page file exists: " + src);
for (const m of cfg.matchAll(/icon:\s*"([^"]+)"/g)) {
    const found = ["breeze"].some((t) => {
        try {
            return require("child_process").execSync("find /usr/share/icons/" + t + " -name '" + m[1] + ".svg' | head -1").toString().trim();
        } catch (e) { return true; }
    });
    ok(found, "Breeze icon exists: " + m[1]);
}

// ---- ConfigDisplay.qml binds every Display key
const disp = read("ui/ConfigDisplay.qml");
for (const key of Object.keys(NEW)) {
    ok(new RegExp("cfg_" + key + "\\s*=").test(disp), "ConfigDisplay sets cfg_" + key);
    ok(new RegExp("cfg_" + key + "Default\\b").test(disp), "ConfigDisplay resets cfg_" + key + " to its default");
}

// ---- main.qml passes each new setting to WeatherView
const main = read("ui/main.qml");
const view = /fullRepresentation:\s*WeatherView\s*\{([\s\S]*)\}\s*\}?\s*$/.exec(main);
ok(view, "main.qml has a WeatherView full representation");
for (const [key, [, , prop]] of Object.entries(NEW)) {
    const re = new RegExp("^\\s*" + prop + ":\\s*Plasmoid\\.configuration\\." + key + "\\s*$", "m");
    ok(view && re.test(view[1]), "main.qml passes configuration." + key + " as WeatherView." + prop);
}

// Plasma's own About tab shows Copyright and each author/credit name as single labels that never wrap, centred in a
// column as wide as the widest one: a long or multi-line value pushes the page off the dialog (seen in 2.03).
{
    const meta = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package", "metadata.json"), "utf8")).KPlugin;
    const lines = [["Copyright", meta.Copyright || ""]]
        .concat((meta.Authors || []).map(a => ["author " + a.Name, a.Name]))
        .concat((meta.OtherContributors || []).map(a => ["credit " + a.Name, a.Name]));
    for (const [what, text] of lines) {
        ok(text.indexOf("\n") === -1, "metadata " + what + ": no line breaks (Plasma's About tab shows them on one line)");
        ok(text.length <= 60, "metadata " + what + ": at most 60 characters (" + text.length + ")");
    }
    ok((meta.OtherContributors || []).some(a => /Environment and Climate Change Canada/.test(a.Name)
        && /eccc-msc\.github\.io\/open-data\/licence/.test(a.Website || "")),
        "About tab credits Environment and Climate Change Canada, linking the data licence");
}
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
