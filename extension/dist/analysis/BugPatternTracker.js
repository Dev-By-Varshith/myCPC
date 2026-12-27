"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BugPatternTracker = void 0;
const vscode = __importStar(require("vscode"));
const env_1 = require("../env");
class BugPatternTracker {
    constructor() {
        this._patterns = [];
        this._cfHandle = '';
        this._backendUrl = (0, env_1.getBackendUrl)();
        this._initialized = false;
        this._diagnosticCollection = vscode.languages.createDiagnosticCollection('mycpc-bugs');
    }
    async init(cfHandle, backendUrl) {
        this._cfHandle = cfHandle;
        this._backendUrl = backendUrl;
        await this._loadPatterns();
    }
    // ── Load patterns from backend DNA data ──────────────────────────────────────
    async _loadPatterns() {
        if (!this._cfHandle)
            return;
        try {
            const res = await fetch(`${this._backendUrl}/api/dna/history/${this._cfHandle}?limit=50`);
            if (!res.ok)
                return;
            const data = await res.json();
            const sessions = data.history || [];
            if (sessions.length < 5)
                return; // Need at least 5 sessions for patterns
            // Analyze patterns from session data
            const patternCounts = {
                integer_overflow: 0,
                array_not_reset: 0,
                off_by_one: 0,
                mod_forgotten: 0,
                wrong_data_type: 0,
                endl_vs_newline: 0,
            };
            for (const session of sessions) {
                const wa = session.wa_count || 0;
                const rewrites = session.rewrite_count || 0;
                const tle = session.tle_count || 0;
                // Heuristics from session signals
                if (wa >= 3 && rewrites >= 2)
                    patternCounts.integer_overflow++;
                if (wa >= 2 && rewrites >= 1)
                    patternCounts.array_not_reset++;
                if (tle >= 2)
                    patternCounts.endl_vs_newline++;
            }
            // Build patterns list
            this._patterns = [];
            if (patternCounts.integer_overflow >= 3) {
                this._patterns.push({
                    pattern: 'int_overflow',
                    frequency: patternCounts.integer_overflow,
                    suggestion: `You have integer overflow issues in ${patternCounts.integer_overflow} of your recent sessions. Consider using long long by default.`,
                    severity: vscode.DiagnosticSeverity.Warning
                });
            }
            if (patternCounts.array_not_reset >= 3) {
                this._patterns.push({
                    pattern: 'array_reset',
                    frequency: patternCounts.array_not_reset,
                    suggestion: `You frequently forget to reset global arrays (${patternCounts.array_not_reset} sessions). Add memset() at the start of each test case.`,
                    severity: vscode.DiagnosticSeverity.Warning
                });
            }
            if (patternCounts.endl_vs_newline >= 2) {
                this._patterns.push({
                    pattern: 'endl_flush',
                    frequency: patternCounts.endl_vs_newline,
                    suggestion: `TLE in ${patternCounts.endl_vs_newline} sessions. Replace endl with "\\n" — endl flushes the buffer and is 10x slower.`,
                    severity: vscode.DiagnosticSeverity.Warning
                });
            }
            this._initialized = true;
        }
        catch { /* Backend offline, skip */ }
    }
    // ── Analyze current file for known bug patterns ────────────────────────────
    analyzeDocument(document) {
        if (!this._initialized || this._patterns.length === 0)
            return;
        if (!['cpp', 'c', 'java'].includes(document.languageId))
            return;
        const text = document.getText();
        const diagnostics = [];
        // Check for integer overflow potential
        if (this._patterns.find(p => p.pattern === 'int_overflow')) {
            this._findIntOverflow(document, text, diagnostics);
        }
        // Check for endl vs \n
        if (this._patterns.find(p => p.pattern === 'endl_flush')) {
            this._findEndlUsage(document, text, diagnostics);
        }
        // Check for array reset patterns
        if (this._patterns.find(p => p.pattern === 'array_reset')) {
            this._findArrayReset(document, text, diagnostics);
        }
        this._diagnosticCollection.set(document.uri, diagnostics);
    }
    _findIntOverflow(doc, text, diagnostics) {
        // Flag int * int or int + large_constant patterns that look risky
        const lines = text.split('\n');
        lines.forEach((line, i) => {
            // Look for multiplication of int variables that could overflow
            if (/\bint\b.*\*.*\bint\b/.test(line) && !/long long/.test(line)) {
                const range = new vscode.Range(i, 0, i, line.length);
                const diag = new vscode.Diagnostic(range, '🧬 myCPC: You\'ve had integer overflow issues in recent sessions. Consider: (long long)a * b or use ll typedef.', vscode.DiagnosticSeverity.Warning);
                diag.source = 'myCPC Bug Pattern';
                diagnostics.push(diag);
            }
        });
    }
    _findEndlUsage(doc, text, diagnostics) {
        const lines = text.split('\n');
        lines.forEach((line, i) => {
            if (/<<\s*endl/.test(line)) {
                const col = line.indexOf('endl');
                const range = new vscode.Range(i, col, i, col + 4);
                const diag = new vscode.Diagnostic(range, '🧬 myCPC: You\'ve had TLE issues. endl flushes the buffer — use "\\n" for 10x faster I/O.', vscode.DiagnosticSeverity.Warning);
                diag.source = 'myCPC Bug Pattern';
                diagnostics.push(diag);
            }
        });
    }
    _findArrayReset(doc, text, diagnostics) {
        // Detect global array declarations without reset in main/solve
        const hasGlobalArrays = /^(int|long long|bool)\s+\w+\[/.test(text);
        const hasMemset = /memset\s*\(/.test(text) || /fill\s*\(/.test(text);
        const hasMultipleTestCases = /while\s*\(\s*t\s*--/.test(text) || /for\s*\(.*tc.*tc\s*-\s*1/.test(text);
        if (hasGlobalArrays && hasMultipleTestCases && !hasMemset) {
            // Add a diagnostic at line 0 as a general warning
            const range = new vscode.Range(0, 0, 0, 0);
            const diag = new vscode.Diagnostic(range, '🧬 myCPC: You have global arrays + multiple test cases but no memset/fill. You\'ve had this bug in recent sessions!', vscode.DiagnosticSeverity.Warning);
            diag.source = 'myCPC Bug Pattern';
            diagnostics.push(diag);
        }
    }
    // ── Get summary of patterns for status bar ────────────────────────────────
    getPatternSummary() {
        if (!this._initialized || this._patterns.length === 0)
            return '';
        return `⚠ ${this._patterns.length} bug patterns detected`;
    }
    // ── Get patterns for hint display ────────────────────────────────────────
    getPatterns() { return this._patterns; }
    dispose() {
        this._diagnosticCollection.dispose();
    }
}
exports.BugPatternTracker = BugPatternTracker;
//# sourceMappingURL=BugPatternTracker.js.map