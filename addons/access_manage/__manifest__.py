{
    'name': 'User Manage',
    'summary': 'Internal registry of user access (name, email, password, groups)',
    'description': "Internal registry of user access (name, email, password, groups)",
    'depends': ['base', 'web', 'mail'],
    'data': [
        'views/access_manage_views.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'access_manage/static/src/js/user_menu_cleanup.js',
        ],
    },
    'installable': True,
    'application': True,
    'license': 'LGPL-3',
}
