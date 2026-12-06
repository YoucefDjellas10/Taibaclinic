from odoo import fields, models, api
from odoo.exceptions import ValidationError


class PatientPayment(models.Model):
    _name = 'patient.payment'
    _description = 'Payments for patients'
    _order = 'payment_date desc, id desc'

    name = fields.Char(string='ID', readonly=True)
    patient = fields.Many2one('patients', string='Patient')
    appointment = fields.Many2one('appointment.record', string='Appointment')
    currency = fields.Many2one('res.currency',
                               string='Currency',
                               default=lambda self: self.env.ref('base.DZD'))
    amount = fields.Monetary(currency_field='currency',  string='Amount')
    note = fields.Text(string='Note')
    # Date reelle du paiement : par defaut maintenant, modifiable pour
    # antidater un paiement saisi en retard.
    payment_date = fields.Datetime(string='Payment Date',
                                   default=fields.Datetime.now,
                                   index=True)

    def init(self):
        # Paiements existants : reprendre la date de creation.
        self.env.cr.execute(
            "UPDATE patient_payment SET payment_date = create_date "
            "WHERE payment_date IS NULL"
        )

    @api.constrains('payment_date')
    def _check_payment_date(self):
        now = fields.Datetime.now()
        for rec in self:
            if rec.payment_date and rec.payment_date.date() > now.date():
                raise ValidationError("The payment date cannot be in the future.")

    @api.model
    def create(self, vals_list):
        if not isinstance(vals_list, list):
            vals_list = [vals_list]
        for vals in vals_list:
            if not vals.get('payment_date'):
                vals['payment_date'] = fields.Datetime.now()
            # Si appointment existe et patient n'existe pas
            if vals.get('appointment') and not vals.get('patient'):
                appointment = self.env['appointment.record'].browse(vals['appointment'])
                if appointment.patient:
                    vals['patient'] = appointment.patient.id

            if vals.get('appointment') and not vals.get('doctor'):
                appointment = self.env['appointment.record'].browse(vals['appointment'])
                if appointment.doctor:
                    vals['doctor'] = appointment.doctor.id

        records = super().create(vals_list)
        for record in records:
            record.name = f"Pay-{record.id}"
        return records
