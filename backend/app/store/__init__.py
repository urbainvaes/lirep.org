"""The app's storage, in SQLite: one module per domain, all of it under
this one name (`store.get_study`, `store.record_practice_attempt`…).

Two paths are read where they are defined, so a test can point them
elsewhere: `store.db.DB_PATH` and `store.browse.BROWSE_OPENINGS_PATH`."""

import logging

from . import browse, db
from .db import (
    _connect,
)
from .study_rows import (
    DEFAULT_EXPLORER_SETTINGS,
    DEFAULT_SIDE,
    _tree_from_moves,
    moves_fingerprint,
)
from .browse import (
    DEFAULT_STUDIES,
    DEFAULT_STUDY_NAME,
    import_browse_opening,
)
from .users import (
    NEW_ACCOUNT_PREFERENCES,
    anonymous_usernames,
    delete_account,
    get_user,
    list_users,
    register_user,
    register_user_limited,
    server_cache_state,
    set_server_cache,
    set_user_anonymous,
    set_user_preferences,
    touch_user,
    user_aliases,
    user_preferences,
)
from .caches import (
    cache_size,
    eval_cache_get,
    eval_cache_put,
    explorer_cache_get,
    explorer_cache_put,
)
from .studies import (
    StudyChangedElsewhere,
    StudyStatsConflict,
    community_counts,
    create_study,
    delete_study,
    duplicate_study,
    get_shared_study,
    get_study,
    list_shared_studies,
    list_studies,
    merge_study_stats,
    set_study_archived,
    set_study_order,
    set_study_shared,
    update_explorer_settings,
    update_study,
)
from .practice import (
    bullet_outcomes,
    get_practice_states,
    list_practice_answers,
    log_bullet_run,
    practice_totals,
    record_practice_attempt,
)
from .forum import (
    DELETED_AUTHOR,
    add_forum_post,
    count_recent_forum_posts,
    create_forum_topic,
    delete_forum_post,
    get_forum_post,
    get_forum_topic,
    list_forum_topics,
)
from .games import (
    add_study_games,
    count_study_games,
    delete_study_game,
    get_study_games,
    set_study_game_layout,
    set_study_game_pgn,
)
from .schema import (
    init_db,
)

logger = logging.getLogger(__name__)

__all__ = [
    "DEFAULT_EXPLORER_SETTINGS",
    "DEFAULT_SIDE",
    "moves_fingerprint",
    "DEFAULT_STUDIES",
    "DEFAULT_STUDY_NAME",
    "import_browse_opening",
    "NEW_ACCOUNT_PREFERENCES",
    "anonymous_usernames",
    "delete_account",
    "get_user",
    "list_users",
    "register_user",
    "register_user_limited",
    "server_cache_state",
    "set_server_cache",
    "set_user_anonymous",
    "set_user_preferences",
    "touch_user",
    "user_aliases",
    "user_preferences",
    "cache_size",
    "eval_cache_get",
    "eval_cache_put",
    "explorer_cache_get",
    "explorer_cache_put",
    "StudyChangedElsewhere",
    "StudyStatsConflict",
    "community_counts",
    "create_study",
    "delete_study",
    "duplicate_study",
    "get_shared_study",
    "get_study",
    "list_shared_studies",
    "list_studies",
    "merge_study_stats",
    "set_study_archived",
    "set_study_order",
    "set_study_shared",
    "update_explorer_settings",
    "update_study",
    "bullet_outcomes",
    "get_practice_states",
    "list_practice_answers",
    "log_bullet_run",
    "practice_totals",
    "record_practice_attempt",
    "DELETED_AUTHOR",
    "add_forum_post",
    "count_recent_forum_posts",
    "create_forum_topic",
    "delete_forum_post",
    "get_forum_post",
    "get_forum_topic",
    "list_forum_topics",
    "add_study_games",
    "count_study_games",
    "delete_study_game",
    "get_study_games",
    "set_study_game_layout",
    "set_study_game_pgn",
    "init_db",
    "browse",
    "db",
]
