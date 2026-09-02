/** @odoo-module **/

import { Component, useState, onWillStart } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { router } from "@web/core/browser/router";
import { _t } from "@web/core/l10n/translation";

// Repli de persistance pour survivre a un rafraichissement (F5) : sessionStorage
// est propre a l'onglet et peut lever en navigation privee, d'ou les try/catch.
const STORAGE_PREFIX = "patients_list.patient_file.";

function readStored(key) {
    try {
        return sessionStorage.getItem(STORAGE_PREFIX + key) || "";
    } catch {
        return "";
    }
}

function writeStored(key, value) {
    try {
        if (value) {
            sessionStorage.setItem(STORAGE_PREFIX + key, String(value));
        } else {
            sessionStorage.removeItem(STORAGE_PREFIX + key);
        }
    } catch {
        // stockage indisponible : on se contente de l'URL
    }
}

export class PatientFilePage extends Component {
    static template = "patients_list.PatientFilePage";

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");

        const act = this.props.action || {};
        // Les params d'une action client ne survivent pas a un rafraichissement.
        // On les relit donc depuis l'URL, puis depuis sessionStorage : ce dernier
        // ne depend pas du router et resiste a tous les cas de figure.
        const url = router.current || {};
        this.patientId =
            (act.params && act.params.patient_id) ||
            (act.context && act.context.patient_id) ||
            parseInt(url.patient_id, 10) ||
            parseInt(readStored("patient_id"), 10) ||
            false;
        // Recherche d'origine, pour revenir sur la meme liste de resultats.
        this.searchQuery =
            (act.params && act.params.search_query) ||
            (act.context && act.context.search_query) ||
            url.search_query ||
            readStored("search_query") ||
            "";

        if (this.patientId) {
            writeStored("patient_id", this.patientId);
            writeStored("search_query", this.searchQuery);
            const urlState = { patient_id: this.patientId };
            if (this.searchQuery) {
                urlState.search_query = this.searchQuery;
            }
            router.replaceState(urlState);
        }

        this.state = useState({
            patient: null,
            appointments: [],
            loading: true,
        });

        onWillStart(async () => {
            await this._load();
        });
    }

    // -- Libelles traduisibles -------------------------------------------------

    get labels() {
        return {
            clinicName: _t("Taiba Dental Clinic"),
            patientFile: _t("Patient File"),
            lastName: _t("Last Name"),
            firstName: _t("First Name"),
            age: _t("Age"),
            mobile: _t("Mobile"),
            years: _t("years"),
            addContact: _t("Add Contact"),
            addAttachment: _t("Add Attachment"),
            addAppointment: _t("Add Appointment"),
            addPayment: _t("Add Payment"),
            total: _t("Total"),
            totalPaid: _t("Total Paid"),
            totalDebt: _t("Total Debt"),
            appointmentDate: _t("Appointment Date"),
            treatment: _t("Treatment"),
            price: _t("Price"),
            paid: _t("Paid"),
            debt: _t("Debt"),
            subtotal: _t("Subtotal"),
            noTreatment: _t("No treatment recorded"),
            noAppointment: _t("No appointment"),
            noAppointmentMsg: _t("This patient has no appointment yet."),
            loading: _t("Loading patient file..."),
            openRecord: _t("Open the appointment"),
            backToSearch: _t("Back to search"),
            printFile: _t("Print the file (PDF)"),
            notFound: _t("Patient not found"),
        };
    }

    // -- Chargement ------------------------------------------------------------

    async _load() {
        this.state.loading = true;
        try {
            if (!this.patientId) {
                this.state.patient = null;
                return;
            }

            const patients = await this.orm.read(
                "patients",
                [this.patientId],
                ["name", "first_name", "last_name", "gender", "age", "mobile",
                 "email", "stage", "patient_type"]
            );
            this.state.patient = patients.length ? patients[0] : null;
            if (!this.state.patient) {
                return;
            }

            const appointments = await this.orm.searchRead(
                "appointment.record",
                [["patient", "=", this.patientId]],
                ["id", "name", "date", "status", "reason", "gross_total", "discount",
                 "net_total", "total_payments", "balance_payments"],
                { order: "date desc" }
            );

            // Les lignes de traitement de tous les rendez-vous en une requete,
            // puis regroupement par rendez-vous.
            let linesByAppointment = {};
            if (appointments.length) {
                const lines = await this.orm.searchRead(
                    "treatment.plan.lines",
                    [["appointment", "in", appointments.map((a) => a.id)]],
                    ["appointment", "treatment", "quantity", "price", "total"],
                    { order: "id asc" }
                );
                for (const line of lines) {
                    const key = line.appointment ? line.appointment[0] : 0;
                    if (!linesByAppointment[key]) {
                        linesByAppointment[key] = [];
                    }
                    linesByAppointment[key].push(line);
                }
            }

            this.state.appointments = appointments.map((a) => ({
                ...a,
                lines: linesByAppointment[a.id] || [],
            }));
        } catch (e) {
            console.error("PatientFile: chargement impossible", e);
            this.state.patient = null;
            this.state.appointments = [];
        } finally {
            this.state.loading = false;
        }
    }

    // -- Totaux ----------------------------------------------------------------

    get totalAmount() {
        return this.state.appointments.reduce((s, a) => s + (a.net_total || 0), 0);
    }

    get totalPaid() {
        return this.state.appointments.reduce((s, a) => s + (a.total_payments || 0), 0);
    }

    get totalDebt() {
        return this.totalAmount - this.totalPaid;
    }

    // -- Formatage -------------------------------------------------------------

    // Format unique dans toute la page : jj/mm/aaaa
    formatDate(dateStr) {
        if (!dateStr) {
            return "-";
        }
        const d = new Date(dateStr.replace(" ", "T"));
        if (isNaN(d.getTime())) {
            return "-";
        }
        const pad = (n) => String(n).padStart(2, "0");
        return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear();
    }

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

    getInitials(name) {
        if (!name) {
            return "?";
        }
        return name.split(" ").filter(Boolean).slice(0, 2)
            .map((w) => (w[0] ? w[0].toUpperCase() : ""))
            .join("");
    }

    statusLabel(status) {
        const map = {
            scheduled: _t("Scheduled"),
            confirmed: _t("Confirmed"),
            in_progress: _t("In Treatment"),
            completed: _t("Completed"),
            cancelled: _t("Cancelled"),
        };
        return map[status] || status || "";
    }

    statusClass(status) {
        const map = {
            scheduled: "pf_badge_scheduled",
            confirmed: "pf_badge_confirmed",
            in_progress: "pf_badge_progress",
            completed: "pf_badge_completed",
            cancelled: "pf_badge_cancelled",
        };
        return map[status] || "pf_badge_default";
    }

    // -- Actions ---------------------------------------------------------------

    openAppointment(appointmentId) {
        this.action.doAction({
            type: "ir.actions.act_window",
            res_model: "appointment.record",
            res_id: appointmentId,
            views: [[false, "form"]],
            target: "current",
        });
    }

    // Rejoue les boutons definis sur le modele patients : la logique metier
    // (wizards, valeurs par defaut) reste cote Python.
    //
    // doActionButton et non orm.call + doAction : il passe par l'endpoint
    // call_button, qui complete l'action renvoyee par Python (notamment "views",
    // deduit de "view_mode"). Avec un simple call_kw, l'action arrive brute et
    // le client plante sur action.views.map().
    async _runPatientAction(method) {
        await this.action.doActionButton({
            type: "object",
            name: method,
            resModel: "patients",
            resId: this.patientId,
            context: {},
            onClose: () => this._load(),
        });
    }

    onAddContact() {
        return this._runPatientAction("action_add_contact");
    }

    onAddAttachment() {
        return this._runPatientAction("action_add_attachments");
    }

    onAddAppointment() {
        return this._runPatientAction("action_add_appointments");
    }

    onAddPayment() {
        return this._runPatientAction("action_add_payment");
    }

    // Rapport QWeb : la mise en page vit cote serveur, pas dans cette page.
    onPrint() {
        return this._runPatientAction("action_print_file");
    }

    // Retour sur la recherche, avec les memes resultats qu'a l'aller.
    // clearBreadcrumbs evite d'empiler Recherche > Fiche > Recherche.
    backToSearch() {
        this.action.doAction(
            {
                type: "ir.actions.client",
                tag: "patients_list.patient_search_action",
                name: _t("Patient Search"),
                params: { search_query: this.searchQuery },
                context: { search_query: this.searchQuery },
            },
            { clearBreadcrumbs: true }
        );
    }
}

registry.category("actions").add("patients_list.patient_file_action", PatientFilePage);
