"""chatmessage reply_to_id

Links a tester's answer to the assistant's question it answers (clarification).

Revision ID: e6a3c9d4f572
Revises: d5f2b8c3e461
Create Date: 2026-12-16 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e6a3c9d4f572'
down_revision: Union[str, Sequence[str], None] = 'd5f2b8c3e461'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('ChatMessage', schema=None) as batch_op:
        batch_op.add_column(sa.Column('reply_to_id', sa.Integer(), nullable=True))
        batch_op.create_index('ix_ChatMessage_reply_to_id', ['reply_to_id'])
        batch_op.create_foreign_key('fk_chatmessage_reply_to', 'ChatMessage', ['reply_to_id'], ['id'])


def downgrade() -> None:
    with op.batch_alter_table('ChatMessage', schema=None) as batch_op:
        batch_op.drop_constraint('fk_chatmessage_reply_to', type_='foreignkey')
        batch_op.drop_index('ix_ChatMessage_reply_to_id')
        batch_op.drop_column('reply_to_id')
