import { Component, useEffect, useExternalListener, useState } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { user } from "@web/core/user";
import { useBus, useService } from "@web/core/utils/hooks";
import {
    closeDrawer,
    sidebarState,
    toggleCollapsed,
} from "@main_menu/components/sidebar/sidebar_store";

export class MainSidebar extends Component {
    static template = "main_menu.MainSidebar";
    static props = {};

    setup() {
        this.menuService = useService("menu");
        this.ui = useState(useService("ui"));
        this.state = useState(sidebarState);
        this.companyName = user.activeCompany?.name;

        useBus(this.env.bus, "MENUS:APP-CHANGED", () => this.render());

        // Reserve the sidebar column in the layout (desktop/tablet only)
        useEffect(
            (isSmall) => {
                document.body.classList.toggle("o_main_sidebar_on", !isSmall);
                if (!isSmall) {
                    closeDrawer();
                }
                return () => document.body.classList.remove("o_main_sidebar_on");
            },
            () => [this.ui.isSmall]
        );

        useExternalListener(window, "keydown", (ev) => {
            if (ev.key === "Escape" && this.state.drawerOpen) {
                closeDrawer();
            }
        });
    }

    get apps() {
        return this.menuService.getApps().filter((app) => app.xmlid !== "main_menu.main_menu_root");
    }

    get currentAppId() {
        return this.menuService.getCurrentApp()?.id;
    }

    get isCollapsed() {
        return !this.ui.isSmall && this.state.collapsed;
    }

    get toggleLabel() {
        if (this.ui.isSmall) {
            return _t("Close menu");
        }
        return this.isCollapsed ? _t("Expand menu") : _t("Collapse menu");
    }

    get toggleIcon() {
        if (this.ui.isSmall) {
            return "fa-times";
        }
        return this.isCollapsed ? "fa-angle-double-right" : "fa-angle-double-left";
    }

    getMenuItemHref(app) {
        return `/odoo/${app.actionPath || "action-" + app.actionID}`;
    }

    async onClickApp(app) {
        closeDrawer();
        await this.menuService.selectMenu(app);
    }

    onToggle() {
        if (this.ui.isSmall) {
            closeDrawer();
        } else {
            toggleCollapsed();
        }
    }

    onCloseDrawer() {
        closeDrawer();
    }
}
