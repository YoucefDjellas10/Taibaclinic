/** @odoo-module **/

import { Component, useState, onWillStart } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const MONTHS = [
    "Janvier","Fevrier","Mars","Avril","Mai","Juin",
    "Juillet","Aout","Septembre","Octobre","Novembre","Decembre"
];

function pad(n) { return String(n).padStart(2, "0"); }
function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseIso(s) {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
}
function monthBounds(y, m) {           // m : 0-11
    return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
}

class DoctorDashboard extends Component {
    static template = "doctors_list.DoctorDashboard";

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        const now = new Date();
        const b = monthBounds(now.getFullYear(), now.getMonth());
        this.state = useState({
            dateFrom: b.from,
            dateTo:   b.to,
            doctorId: 0,
            data:     null,
            loading:  true,
        });
        onWillStart(() => this.loadData());
    }

    async loadData() {
        this.state.loading = true;
        this.state.data = await this.orm.call(
            "doctor.dashboard",
            "get_dashboard_data",
            [this.state.dateFrom, this.state.dateTo, this.state.doctorId || false]
        );
        this.state.dateFrom = this.state.data.date_from;
        this.state.dateTo   = this.state.data.date_to;
        this.state.loading = false;
    }

    // -- Periode -------------------------------------------------------------

    get _fromDate() { return parseIso(this.state.dateFrom); }

    async _setMonth(y, m) {
        const b = monthBounds(y, m);
        this.state.dateFrom = b.from;
        this.state.dateTo = b.to;
        await this.loadData();
    }

    async prevMonth() {
        const d = this._fromDate;
        await this._setMonth(d.getFullYear(), d.getMonth() - 1);
    }

    async nextMonth() {
        const d = this._fromDate;
        await this._setMonth(d.getFullYear(), d.getMonth() + 1);
    }

    async goCurrentMonth() {
        const now = new Date();
        await this._setMonth(now.getFullYear(), now.getMonth());
    }

    async onDateFrom(ev) {
        if (!ev.target.value) return;
        this.state.dateFrom = ev.target.value;
        await this.loadData();
    }

    async onDateTo(ev) {
        if (!ev.target.value) return;
        this.state.dateTo = ev.target.value;
        await this.loadData();
    }

    async onDoctorChange(ev) {
        this.state.doctorId = parseInt(ev.target.value) || 0;
        await this.loadData();
    }

    get isFullMonth() {
        const d = this._fromDate;
        const b = monthBounds(d.getFullYear(), d.getMonth());
        return this.state.dateFrom === b.from && this.state.dateTo === b.to;
    }

    get monthLabel() {
        if (this.isFullMonth) {
            const d = this._fromDate;
            return MONTHS[d.getMonth()] + " " + d.getFullYear();
        }
        const f = (s) => parseIso(s).toLocaleDateString("fr-FR",
            { day: "2-digit", month: "short", year: "numeric" });
        return `${f(this.state.dateFrom)} → ${f(this.state.dateTo)}`;
    }

    get isCurrentMonth() {
        const now = new Date();
        const b = monthBounds(now.getFullYear(), now.getMonth());
        return this.state.dateFrom === b.from && this.state.dateTo === b.to;
    }

    // -- Ouverture des listes --------------------------------------------------

    async openAppointments(doc) {
        const action = await this.orm.call("doctor.dashboard", "action_open_appointments",
            [doc.id, this.state.dateFrom, this.state.dateTo]);
        this.action.doAction(action);
    }

    async openPayments(doc, ev) {
        if (ev) ev.stopPropagation();
        const action = await this.orm.call("doctor.dashboard", "action_open_payments",
            [doc.id, this.state.dateFrom, this.state.dateTo]);
        this.action.doAction(action);
    }

    // -- Format ----------------------------------------------------------------

    fmt(amount) {
        return new Intl.NumberFormat("fr-DZ", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(amount || 0) + " DA";
    }

    initials(name) {
        if (!name) return "?";
        return name.split(" ").filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase();
    }

    clinicPct(docPct) { return 100 - (docPct || 0); }

    clinicRate() {
        if (!this.state.data || !this.state.data.stats.total_net) return 0;
        const s = this.state.data.stats;
        return Math.round(s.total_clinic_earnings / s.total_net * 100);
    }
}

registry.category("actions").add("doctor_dashboard", DoctorDashboard);
