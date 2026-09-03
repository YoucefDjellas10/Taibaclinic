from odoo import fields, models, api


class TreatmentPlan(models.Model):
    _name = 'treatment.plan.lines'
    _description = 'lines plan of patients treatments'

    name = fields.Char(string='ID', readonly=True)
    plan = fields.Many2one('treatment.plan', string='Deal')
    appointment = fields.Many2one('appointment.record', string='Deal')
    treatment = fields.Many2one('treatments', string='Treatment')
    quantity = fields.Integer(string='Qte', default="1")
    currency = fields.Many2one('res.currency',
                               string='Currency',
                               default=lambda self: self.env.ref('base.DZD'))
    price = fields.Monetary(string='Price', currency_field='currency', readonly=False)
    total = fields.Monetary(string='Total', currency_field='currency', compute='computed_total')
    teeth = fields.Many2many('teeth', string='Teeth')
    treatment_date = fields.Datetime(string='Treatment date', default=fields.Datetime.now)

    @api.depends('price', 'quantity')
    def computed_total(self):
        for record in self:
            record.total = record.price * record.quantity

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for record in records:
            record.name = f"Quota-{record.id}"
        return records
