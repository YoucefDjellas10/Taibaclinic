from odoo import models, fields, api
from odoo.exceptions import ValidationError


class PurchasePaymentWizard(models.TransientModel):
    """Versement sur un bon de commande deja receptionne.

    Ne touche pas au stock (c'est le role de la reception) : il enregistre un
    montant, met a jour le cumul paye et cree la depense correspondante.
    """
    _name = "purchase.payment.wizard"
    _description = "Purchase Payment Wizard"

    order_id = fields.Many2one('purchase.order.record', string='Order', required=True)
    currency_id = fields.Many2one('res.currency', related='order_id.currency', readonly=True)

    amount_total = fields.Monetary(string='Order Total', readonly=True,
                                   currency_field='currency_id')
    amount_already_paid = fields.Monetary(string='Already Paid', readonly=True,
                                          currency_field='currency_id')
    amount_remaining = fields.Monetary(string='Remaining', readonly=True,
                                       currency_field='currency_id')
    amount_to_pay = fields.Monetary(string='Amount to Pay',
                                    currency_field='currency_id')
    note = fields.Text(string='Note')
    payment_date = fields.Datetime(string='Payment Date', required=True,
                                   default=fields.Datetime.now)

    @api.constrains('payment_date')
    def _check_payment_date(self):
        for wizard in self:
            if wizard.payment_date and wizard.payment_date.date() > fields.Datetime.now().date():
                raise ValidationError("The payment date cannot be in the future.")

    @api.constrains('amount_to_pay')
    def _check_amount(self):
        for wizard in self:
            if wizard.amount_to_pay <= 0:
                raise ValidationError("Amount to pay must be greater than zero.")
            if wizard.amount_to_pay > wizard.amount_remaining:
                raise ValidationError(
                    f"Amount to pay ({wizard.amount_to_pay}) cannot exceed "
                    f"the remaining amount ({wizard.amount_remaining})."
                )

    def action_confirm_payment(self):
        self.ensure_one()
        self.order_id.register_payment(self.amount_to_pay, note=self.note,
                                         payment_date=self.payment_date)
        return {'type': 'ir.actions.act_window_close'}
