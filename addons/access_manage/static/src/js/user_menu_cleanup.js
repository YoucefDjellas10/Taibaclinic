/** @odoo-module **/

import { registry } from "@web/core/registry";

/**
 * Menu utilisateur (coin superieur droit) : ne laisser que
 * "My Preferences" et "Log out".
 *
 * Les cles correspondent aux entrees du registre "user_menuitems" :
 *   - web/static/src/webclient/user_menu/user_menu_items.js
 *   - mail/static/src/core/common/im_status_dropdown.js  (im_status)
 *
 * Ce module declare "web" et "mail" en dependances pour que ce fichier
 * soit charge apres eux, sinon les entrees seraient reajoutees ensuite.
 */
const HIDDEN_ITEMS = [
    "support",       // Help
    "shortcuts",     // Shortcuts
    "separator",     // trait de separation devenu inutile
    "im_status",     // Online (statut de presence, module mail)
    "odoo_account",  // My Odoo.com Account
    "install_pwa",   // Install App
];

const userMenu = registry.category("user_menuitems");

for (const item of HIDDEN_ITEMS) {
    if (userMenu.contains(item)) {
        userMenu.remove(item);
    }
}
