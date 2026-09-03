from odoo import fields, models, api


class QuotationsTreatment(models.Model):
    _name = 'quotations.treatment'
    _description = 'quotations Treatment for patients'

    name = fields.Char(string='ID', readonly=True)
    quotation = fields.Many2one('quotations', string='Quotation')
    treatment = fields.Many2one('treatments', string='Treatment')
    quantity = fields.Integer(string='Qte', default="1")
    currency = fields.Many2one('res.currency',
                               string='Currency',
                               default=lambda self: self.env.ref('base.DZD'))
    price = fields.Monetary(string='Price', currency_field='currency')
    total = fields.Monetary(string='Total', currency_field='currency', compute='computed_total')
    teeth = fields.Many2many('teeth', string='Teeth')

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
