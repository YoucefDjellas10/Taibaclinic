/** @odoo-module **/

import { Component, useState, onWillStart } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { _t } from "@web/core/l10n/translation";

export class PaymentsPage extends Component {
    static template = "patients_list.PaymentsPage";

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");

        const { from, to } = this._rangeFor("month");

        this.state = useState({
            payments: [],
            loading: true,
            period: "month",
            dateFrom: from,
            dateTo: to,
            queryPatient: "",
            userId: "all",
            amountMin: "",
            amountMax: "",
            showFilters: false,
        });

        onWillStart(async () => {
            await this._loadPayments();
        });
    }

    // -- Libelles traduisibles -------------------------------------------------

    get labels() {
        return {
            title: _t("Collections"),
            refresh: _t("Refresh"),
            newPayment: _t("New Payment"),
            totalCollected: _t("Total Collected"),
            payments: _t("Payments"),
            average: _t("Average"),
            patients: _t("Patients"),
            filters: _t("Filters"),
            from: _t("From"),
            to: _t("To"),
            patient: _t("Patient"),
            patientPlaceholder: _t("Patient name..."),
            collectedBy: _t("Collected By"),
            all: _t("All"),
            amountMin: _t("Min Amount"),
            amountMax: _t("Max Amount"),
            reset: _t("Reset"),
            resetFilters: _t("Reset filters"),
            loading: _t("Loading collections..."),
            noResultsTitle: _t("No collections"),
            noResultsMsg: _t("No payment for"),
            withFilters: _t("with the applied filters"),
            paymentsCount: _t("payment(s)"),
            noPatient: _t("No patient"),
        };
    }

    // -- Helpers de date -------------------------------------------------------

    _pad(n) {
        return String(n).padStart(2, "0");
    }

    _iso(date) {
        return date.getFullYear() + "-" + this._pad(date.getMonth() + 1) + "-" + this._pad(date.getDate());
    }

    // Bornes (YYYY-MM-DD) d'une periode nommee.
    _rangeFor(period) {
        const now = new Date();
        const y = now.getFullYear();
        const m = now.getMonth();

        if (period === "today") {
            const d = this._iso(now);
            return { from: d, to: d };
        }
        if (period === "week") {
            const day = now.getDay();               // 0 = dimanche
            const shift = day === 0 ? 6 : day - 1;  // semaine demarrant le lundi
            const monday = new Date(y, m, now.getDate() - shift);
            const sunday = new Date(y, m, now.getDate() - shift + 6);
            return { from: this._iso(monday), to: this._iso(sunday) };
        }
        if (period === "last_month") {
            return {
                from: this._iso(new Date(y, m - 1, 1)),
                to: this._iso(new Date(y, m, 0)),
            };
        }
        // "month" par defaut
        return {
            from: this._iso(new Date(y, m, 1)),
            to: this._iso(new Date(y, m + 1, 0)),
        };
    }

    // -- Chargement ------------------------------------------------------------

    async _loadPayments() {
        this.state.loading = true;
        try {
            const domain = [];
            if (this.state.dateFrom) {
                domain.push(["payment_date", ">=", this.state.dateFrom + " 00:00:00"]);
            }
            if (this.state.dateTo) {
                domain.push(["payment_date", "<=", this.state.dateTo + " 23:59:59"]);
            }
            this.state.payments = await this.orm.searchRead(
                "patient.payment",
                domain,
                ["id", "name", "patient", "appointment", "amount", "note",
                 "create_uid", "create_date", "payment_date"],
                { order: "payment_date desc, id desc" }
            );
        } catch (e) {
            console.error("PaymentsPage: chargement impossible", e);
            this.state.payments = [];
        } finally {
            this.state.loading = false;
        }
    }

    async refresh() {
        await this._loadPayments();
    }

    // -- Periodes --------------------------------------------------------------

    get periodOptions() {
        return [
            { key: "today", label: _t("Today") },
            { key: "week", label: _t("This week") },
            { key: "month", label: _t("This month") },
            { key: "last_month", label: _t("Last month") },
            { key: "custom", label: _t("Custom") },
        ];
    }

    async setPeriod(key) {
        this.state.period = key;
        if (key !== "custom") {
            const { from, to } = this._rangeFor(key);
            this.state.dateFrom = from;
            this.state.dateTo = to;
        }
        await this._loadPayments();
    }

    async onDateFromChange(ev) {
        this.state.dateFrom = ev.target.value;
        this.state.period = "custom";
        await this._loadPayments();
    }

    async onDateToChange(ev) {
        this.state.dateTo = ev.target.value;
        this.state.period = "custom";
        await this._loadPayments();
    }

    get periodLabel() {
        const opt = this.periodOptions.find((o) => o.key === this.state.period);
        if (this.state.period === "custom" || !opt) {
            return this.formatDate(this.state.dateFrom) + " - " + this.formatDate(this.state.dateTo);
        }
        return opt.label;
    }

    // -- Filtres cote client ---------------------------------------------------

    onPatientQueryChange(ev) {
        this.state.queryPatient = ev.target.value;
    }

    onUserChange(ev) {
        this.state.userId = ev.target.value;
    }

    onAmountMinChange(ev) {
        this.state.amountMin = ev.target.value;
    }

    onAmountMaxChange(ev) {
        this.state.amountMax = ev.target.value;
    }

    toggleFilters() {
        this.state.showFilters = !this.state.showFilters;
    }

    resetFilters() {
        this.state.queryPatient = "";
        this.state.userId = "all";
        this.state.amountMin = "";
        this.state.amountMax = "";
    }

    get hasActiveFilters() {
        return Boolean(this.state.queryPatient) || this.state.userId !== "all"
            || this.state.amountMin !== "" || this.state.amountMax !== "";
    }

    // Emetteurs presents dans la periode chargee.
    get userOptions() {
        const seen = new Map();
        for (const p of this.state.payments) {
            if (p.create_uid) {
                seen.set(p.create_uid[0], p.create_uid[1]);
            }
        }
        return [...seen.entries()]
            .map(([id, name]) => ({ id: String(id), name: name }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    _normalize(str) {
        const s = (str || "").toLowerCase().normalize("NFD");
        let out = "";
        for (const ch of s) {
            const code = ch.charCodeAt(0);
            // ignore les diacritiques combinants (U+0300 a U+036F)
            if (code < 768 || code > 879) {
                out += ch;
            }
        }
        return out.trim();
    }

    get filteredPayments() {
        const q = this._normalize(this.state.queryPatient);
        const min = parseFloat(this.state.amountMin);
        const max = parseFloat(this.state.amountMax);

        return this.state.payments.filter((p) => {
            if (q) {
                const name = this._normalize(p.patient ? p.patient[1] : "");
                if (!name.includes(q)) {
                    return false;
                }
            }
            if (this.state.userId !== "all") {
                const uid = p.create_uid ? String(p.create_uid[0]) : "";
                if (uid !== this.state.userId) {
                    return false;
                }
            }
            if (!isNaN(min) && p.amount < min) {
                return false;
            }
            if (!isNaN(max) && p.amount > max) {
                return false;
            }
            return true;
        });
    }

    // -- Compteurs -------------------------------------------------------------

    get totalAmount() {
        return this.filteredPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
    }

    get countPayments() {
        return this.filteredPayments.length;
    }

    get averageAmount() {
        const n = this.countPayments;
        return n ? this.totalAmount / n : 0;
    }

    get countPatients() {
        const ids = this.filteredPayments
            .map((p) => (p.patient ? p.patient[0] : 0))
            .filter(Boolean);
        return new Set(ids).size;
    }

    // -- Formatage -------------------------------------------------------------

    formatMoney(value) {
        const n = Math.round(value || 0);
        const sign = n < 0 ? "-" : "";
        const digits = String(Math.abs(n));
        let out = "";
        for (let i = 0; i < digits.length; i++) {
            if (i > 0 && (digits.length - i) % 3 === 0) {
                out += " ";
            }
            out += digits[i];
        }
        return sign + out + " DA";
    }

    formatDate(dateStr) {
        if (!dateStr) {
            return "-";
        }
        return new Date(dateStr).toLocaleDateString([], {
            day: "2-digit", month: "short", year: "numeric",
        });
    }

    formatDateTime(dateStr) {
        if (!dateStr) {
            return "-";
        }
        const d = new Date(dateStr);
        const datePart = d.toLocaleDateString([], { day: "2-digit", month: "short" });
        const timePart = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        return datePart + " - " + timePart;
    }

    getInitials(name) {
        if (!name) {
            return "?";
        }
        return name.split(" ").slice(0, 2)
            .map((w) => (w[0] ? w[0].toUpperCase() : ""))
            .join("");
    }

    // -- Actions ---------------------------------------------------------------

    openPayment(id) {
        this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "patient.payment",
            res_id: id,
            views: [[false, "form"]],
            target: "current",
        });
    }

    openPatient(patientId, ev) {
        if (ev) {
            ev.stopPropagation();
        }
        if (!patientId) {
            return;
        }
        this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "patients",
            res_id: patientId,
            views: [[false, "form"]],
            target: "current",
        });
    }

    openNewPayment() {
        this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "patient.payment",
            views: [[false, "form"]],
            target: "current",
        });
    }
}

registry.category("actions").add("patients_list.payments_page_action", PaymentsPage);
