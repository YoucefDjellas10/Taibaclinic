from odoo import models, fields, api
from odoo.exceptions import UserError


class PurchaseOrderRecord(models.Model):
    _name = "purchase.order.record"
    _description = "Purchase Order"

    name = fields.Char(string='Reference', readonly=True)

    status = fields.Selection([
        ('draft', 'Draft'),
        ('confirmed', 'Confirmed'),
        ('received', 'Received'),
        ('cancelled', 'Cancelled')
    ], string='Status', default='draft')

    # ── Payment fields ─────────────────────────────────────────────
    payment_status = fields.Selection([
        ('unpaid', 'Unpaid'),
        ('partial', 'Partially Paid'),
        ('paid', 'Paid'),
    ], string='Payment Status', default='unpaid', readonly=True)

    paid_amount = fields.Monetary(
        string='Paid Amount',
        currency_field='currency',
        readonly=True
    )
    payment_date = fields.Date(string='Payment Date', readonly=True)
    paid_by = fields.Many2one('res.users', string='Paid By', readonly=True)

    amount_remaining = fields.Monetary(
        string='Remaining Amount',
        currency_field='currency',
        compute='_compute_amount_remaining',
        store=True,
    )

    # ── Main fields ────────────────────────────────────────────────
    supplier_id = fields.Many2one('supplier.record', string='Supplier', required=True)
    order_date = fields.Datetime(string='Order Date', default=fields.Datetime.now)
    expected_date = fields.Date(string='Expected Delivery Date')

    currency = fields.Many2one(
        'res.currency',
        string='Currency',
        required=True,
        default=lambda self: self.env.ref('base.DZD')
    )

    line_ids = fields.One2many(
        'purchase.order.line',
        'order_id',
        string='Order Lines'
    )

    total = fields.Monetary(
        string='Total',
        currency_field='currency',
        compute='_compute_total',
        store=True
    )

    note = fields.Text(string='Note')

    attachment_ids = fields.Many2many(
        'ir.attachment',
        'purchase_order_attachment_rel',
        'order_id',
        'attachment_id',
        string='Attachments'
    )

    # ── Audit fields ───────────────────────────────────────────────
    confirmed_by = fields.Many2one('res.users', string='Confirmed by', readonly=True)
    confirmation_date = fields.Date(string='Confirmation date', readonly=True)
    received_by = fields.Many2one('res.users', string='Received by', readonly=True)
    reception_date = fields.Date(string='Reception date', readonly=True)
    cancelled_by = fields.Many2one('res.users', string='Cancelled by', readonly=True)
    cancellation_date = fields.Date(string='Cancellation date', readonly=True)

    # ── Compute ────────────────────────────────────────────────────
    @api.depends('line_ids.subtotal')
    def _compute_total(self):
        for rec in self:
            rec.total = sum(rec.line_ids.mapped('subtotal'))

    @api.depends('total', 'paid_amount')
    def _compute_amount_remaining(self):
        for rec in self:
            rec.amount_remaining = (rec.total or 0.0) - (rec.paid_amount or 0.0)

    def register_payment(self, amount, note=None, payment_date=None):
        """Ajoute un versement : cumule le paye, ajuste le statut et cree la
        depense. Le stock n'est pas touche, c'est le role de la reception."""
        self.ensure_one()
        payment_date = payment_date or fields.Datetime.now()
        new_paid = (self.paid_amount or 0.0) + amount
        if new_paid >= self.total:
            status = 'paid'
        elif new_paid > 0:
            status = 'partial'
        else:
            status = 'unpaid'
        self.write({
            'paid_amount': new_paid,
            'payment_status': status,
            'payment_date': fields.Date.context_today(self, payment_date),
            'paid_by': self.env.uid,
        })
        self.env['expense.record'].create({
            'type': 2,
            'amount': amount,
            'Date': payment_date,
            'currency': self.currency.id,
            'purchase': self.id,
            'note': note or f"Payment for {self.name}",
        })

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for record in records:
            record.name = f"PO-{record.id}"
        return records

    # ── Status actions ─────────────────────────────────────────────
    def confirme_action(self):
        for record in self:
            if record.status != 'draft':
                raise UserError(f"Only draft orders can be confirmed ('{record.name}' is {record.status}).")
            record.write({
                'status': 'confirmed',
                'confirmed_by': self.env.uid,
                'confirmation_date': fields.Date.today(),
            })

    def receive_action(self):
        """Opens the payment wizard popup."""
        self.ensure_one()
        if self.status != 'confirmed':
            raise UserError("Only confirmed orders can be received.")
        wizard = self.env['purchase.receive.wizard'].create({
            'order_id': self.id,
            'amount': self.total,
            'currency_id': self.currency.id,
            'is_payment_only': False,
        })
        return {
            'type': 'ir.actions.act_window',
            'name': 'Receive Order',
            'res_model': 'purchase.receive.wizard',
            'res_id': wizard.id,
            'view_mode': 'form',
            'target': 'new',
        }

    def action_confirm_receive(self, is_paid=False, paid_amount=0):
        """Called by the wizard after user confirms reception."""
        for record in self:
            # Increment stock for each line
            for line in record.line_ids:
                product = line.product
                product.remaining_qt += line.quantity
                product.purchase_ids = [(4, record.id)]

            record.write({
                'status': 'received',
                'received_by': self.env.uid,
                'reception_date': fields.Date.today(),
            })
            if is_paid and paid_amount:
                record.register_payment(paid_amount)

    def action_register_payment(self):
        """Ouvre le wizard de versement (commande deja receptionnee)."""
        self.ensure_one()
        if self.status != 'received':
            raise UserError("Only received orders can be paid.")
        if self.amount_remaining <= 0:
            raise UserError(f"'{self.name}' is already fully paid.")
        wizard = self.env['purchase.payment.wizard'].create({
            'order_id': self.id,
            'amount_total': self.total,
            'amount_already_paid': self.paid_amount,
            'amount_remaining': self.amount_remaining,
            'amount_to_pay': self.amount_remaining,
        })
        return {
            'type': 'ir.actions.act_window',
            'name': 'Register Payment',
            'res_model': 'purchase.payment.wizard',
            'res_id': wizard.id,
            'view_mode': 'form',
            'target': 'new',
        }

    def cancel_action(self):
        for record in self:
            if record.status in ('received', 'cancelled'):
                raise UserError(f"'{record.name}' cannot be cancelled (status: {record.status}).")
            record.write({
                'status': 'cancelled',
                'cancelled_by': self.env.uid,
                'cancellation_date': fields.Date.today(),
            })


class PurchaseOrderLine(models.Model):
    _name = "purchase.order.line"
    _description = "Purchase Order Line"

    order_id = fields.Many2one(
        'purchase.order.record',
        string='Purchase Order',
        required=True,
        ondelete='cascade'
    )

    product = fields.Many2one('product.record', string='Product', required=True)
    quantity = fields.Float(string='Quantity', default=1.0)
    unit_price = fields.Monetary(string='Unit Price', currency_field='currency_id')

    currency_id = fields.Many2one(
        related='order_id.currency',
        store=True
    )

    subtotal = fields.Monetary(
        string='Subtotal',
        currency_field='currency_id',
        compute='_compute_subtotal',
        store=True
    )

    @api.depends('quantity', 'unit_price')
    def _compute_subtotal(self):
        for line in self:
            line.subtotal = line.quantity * line.unit_price
