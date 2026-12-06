from collections import defaultdict
from datetime import date, datetime, time, timedelta

import pytz

from odoo import api, fields, models
from odoo.exceptions import AccessError


class DoctorDashboard(models.Model):
    _name = 'doctor.dashboard'
    _description = 'Doctor Dashboard'

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------
    @api.model
    def _is_manager(self):
        user = self.env.user
        return (user.has_group('access_rights.group_admin')
                or user.has_group('access_rights.group_ceo')
                or user.has_group('base.group_system'))

    @api.model
    def _allowed_doctors(self):
        """Admin / CEO : tous les medecins. Medecin : uniquement sa propre fiche."""
        Doctors = self.env['doctors'].sudo()
        if self._is_manager():
            return Doctors.search([])
        return Doctors.search([('account', '=', self.env.uid)])

    @api.model
    def _utc_bounds(self, dfrom, dto):
        """Debut / fin de periode (jours locaux) convertis en UTC naif."""
        tz = pytz.timezone(self.env.user.tz or 'Africa/Algiers')
        start = tz.localize(datetime.combine(dfrom, time.min)).astimezone(pytz.utc).replace(tzinfo=None)
        end = tz.localize(datetime.combine(dto + timedelta(days=1), time.min)).astimezone(pytz.utc).replace(tzinfo=None)
        return start, end  # [start, end[

    @api.model
    def _parse_dates(self, date_from, date_to):
        today = fields.Date.context_today(self)
        dfrom = fields.Date.to_date(date_from) if date_from else today.replace(day=1)
        dto = fields.Date.to_date(date_to) if date_to else today
        if dto < dfrom:
            dfrom, dto = dto, dfrom
        return dfrom, dto

    # ------------------------------------------------------------------
    # Donnees du tableau de bord
    # ------------------------------------------------------------------
    @api.model
    def get_dashboard_data(self, date_from=False, date_to=False, doctor_id=False):
        dfrom, dto = self._parse_dates(date_from, date_to)
        start, end = self._utc_bounds(dfrom, dto)

        allowed = self._allowed_doctors()
        doctors = allowed
        if doctor_id:
            doctors = allowed.filtered(lambda d: d.id == int(doctor_id))
        doc_ids = doctors.ids

        Appointment = self.env['appointment.record'].sudo()
        Payment = self.env['patient.payment'].sudo()
        Lab = self.env['dental.lab.order'].sudo()

        # -- RDV de la periode (date du RDV) ---------------------------------
        appointments = Appointment.search([
            ('doctor', 'in', doc_ids),
            ('date', '>=', start), ('date', '<', end),
        ]) if doc_ids else Appointment

        # -- Versements de la periode (date du versement) --------------------
        pay_period = Payment.search([
            ('payment_date', '>=', start), ('payment_date', '<', end),
            '|', ('doctor', 'in', doc_ids), '&', ('doctor', '=', False),
            ('appointment.doctor', 'in', doc_ids),
        ]) if doc_ids else Payment

        # -- Labo de la periode (date de commande labo) ----------------------
        lab_period = Lab.search([
            ('doctor_id', 'in', doc_ids),
            ('state', '!=', 'cancelled'),
            ('order_date', '>=', dfrom), ('order_date', '<=', dto),
        ]) if doc_ids else Lab

        def pay_doctor(p):
            return (p.doctor or p.appointment.doctor).id

        # Base de calcul par RDV : le labo n'est deduit qu'une seule fois.
        # f(t) = max(0, verse jusqu'a t - labo commande jusqu'a t)
        # base periode = f(fin) - f(debut)
        appt_ids = set((pay_period.mapped('appointment') | lab_period.mapped('appointment')).ids)
        all_pays = Payment.search([
            ('appointment', 'in', list(appt_ids)), ('payment_date', '<', end),
        ]) if appt_ids else Payment
        all_labs = Lab.search([
            ('appointment', 'in', list(appt_ids)), ('state', '!=', 'cancelled'),
            ('order_date', '<=', dto), ('doctor_id', 'in', doc_ids),
        ]) if appt_ids else Lab

        paid_before = defaultdict(float)   # (doctor, appt) -> verse avant la periode
        paid_until = defaultdict(float)    # (doctor, appt) -> verse jusqu'a la fin
        lab_before = defaultdict(float)
        lab_until = defaultdict(float)
        for p in all_pays:
            did = pay_doctor(p)
            if did not in doc_ids:
                continue
            key = (did, p.appointment.id)
            paid_until[key] += p.amount
            if p.payment_date and p.payment_date < start:
                paid_before[key] += p.amount
        for lab in all_labs:
            key = (lab.doctor_id.id, lab.appointment.id)
            lab_until[key] += lab.amount_total
            if lab.order_date and lab.order_date < dfrom:
                lab_before[key] += lab.amount_total

        base_by_doc = defaultdict(float)
        for key in set(paid_until) | set(lab_until):
            f_end = max(0.0, paid_until[key] - lab_until[key])
            f_start = max(0.0, paid_before[key] - lab_before[key])
            base_by_doc[key[0]] += f_end - f_start

        # Versements sans RDV : comptes en entier ; labo sans RDV : deduit directement
        for p in pay_period.filtered(lambda x: not x.appointment):
            did = pay_doctor(p)
            if did in doc_ids:
                base_by_doc[did] += p.amount
        for lab in lab_period.filtered(lambda x: not x.appointment):
            base_by_doc[lab.doctor_id.id] -= lab.amount_total

        paid_by_doc = defaultdict(float)
        for p in pay_period:
            paid_by_doc[pay_doctor(p)] += p.amount
        lab_by_doc = defaultdict(float)
        for lab in lab_period:
            lab_by_doc[lab.doctor_id.id] += lab.amount_total

        result = []
        tot = defaultdict(float)
        for doctor in doctors:
            apps = appointments.filtered(lambda a: a.doctor == doctor)
            active = apps.filtered(lambda a: a.status != 'cancelled')
            gross = sum(apps.mapped('net_total'))
            remaining = sum(x for x in active.mapped('balance_payments') if x > 0)
            paid = paid_by_doc[doctor.id]
            labo = lab_by_doc[doctor.id]
            base = base_by_doc[doctor.id]
            lab_deducted = paid - base
            pct = doctor.percentage or 0
            doctor_earn = round(base * pct / 100, 2)
            clinic_earn = round(base - doctor_earn, 2)

            vals = {
                'id': doctor.id,
                'name': doctor.name,
                'speciality': doctor.speciality.name if doctor.speciality else '',
                'percentage': pct,
                'total_appointments': len(apps),
                'completed': len(apps.filtered(lambda a: a.status == 'completed')),
                'in_progress': len(apps.filtered(lambda a: a.status == 'in_progress')),
                'cancelled': len(apps.filtered(lambda a: a.status == 'cancelled')),
                'scheduled': len(apps.filtered(lambda a: a.status in ('scheduled', 'confirmed'))),
                'gross_total': round(gross, 2),
                'remaining_total': round(remaining, 2),
                'labo_total': round(labo, 2),
                'paid_total': round(paid, 2),
                'labo_deducted': round(lab_deducted, 2),
                'net_revenue': round(base, 2),
                'doctor_earnings': doctor_earn,
                'clinic_earnings': clinic_earn,
            }
            result.append(vals)
            for k in ('total_appointments', 'gross_total', 'remaining_total', 'labo_total',
                      'paid_total', 'labo_deducted', 'net_revenue',
                      'doctor_earnings', 'clinic_earnings'):
                tot[k] += vals[k]

        return {
            'doctors': sorted(result, key=lambda d: d['doctor_earnings'], reverse=True),
            'stats': {
                'total_appointments': int(tot['total_appointments']),
                'total_gross': round(tot['gross_total'], 2),
                'total_remaining': round(tot['remaining_total'], 2),
                'total_labo': round(tot['labo_total'], 2),
                'total_paid': round(tot['paid_total'], 2),
                'total_labo_deducted': round(tot['labo_deducted'], 2),
                'total_net': round(tot['net_revenue'], 2),
                'total_doctor_earnings': round(tot['doctor_earnings'], 2),
                'total_clinic_earnings': round(tot['clinic_earnings'], 2),
            },
            'date_from': fields.Date.to_string(dfrom),
            'date_to': fields.Date.to_string(dto),
            'is_manager': self._is_manager(),
            'doctor_options': [{'id': d.id, 'name': d.name} for d in allowed],
        }

    # ------------------------------------------------------------------
    # Ouverture des RDV / versements d'un medecin
    # ------------------------------------------------------------------
    @api.model
    def _check_doctor(self, doctor_id):
        doctor_id = int(doctor_id)
        if doctor_id not in self._allowed_doctors().ids:
            raise AccessError(self.env._("You can only see your own figures."))
        return doctor_id

    @api.model
    def action_open_appointments(self, doctor_id, date_from, date_to):
        doctor_id = self._check_doctor(doctor_id)
        dfrom, dto = self._parse_dates(date_from, date_to)
        start, end = self._utc_bounds(dfrom, dto)
        doctor = self.env['doctors'].sudo().browse(doctor_id)
        return {
            'type': 'ir.actions.act_window',
            'name': f"RDV - {doctor.name}",
            'res_model': 'appointment.record',
            'view_mode': 'list,form',
            'views': [[False, 'list'], [False, 'form']],
            'domain': [('doctor', '=', doctor_id),
                       ('date', '>=', fields.Datetime.to_string(start)),
                       ('date', '<', fields.Datetime.to_string(end))],
            'target': 'current',
        }

    @api.model
    def action_open_payments(self, doctor_id, date_from, date_to):
        doctor_id = self._check_doctor(doctor_id)
        dfrom, dto = self._parse_dates(date_from, date_to)
        start, end = self._utc_bounds(dfrom, dto)
        doctor = self.env['doctors'].sudo().browse(doctor_id)
        return {
            'type': 'ir.actions.act_window',
            'name': f"Versements - {doctor.name}",
            'res_model': 'patient.payment',
            'view_mode': 'list,form',
            'views': [[False, 'list'], [False, 'form']],
            'domain': ['|', ('doctor', '=', doctor_id),
                       '&', ('doctor', '=', False), ('appointment.doctor', '=', doctor_id),
                       ('payment_date', '>=', fields.Datetime.to_string(start)),
                       ('payment_date', '<', fields.Datetime.to_string(end))],
            'target': 'current',
        }
