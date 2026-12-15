"""snapshot link_destinations

Where the snapshot's links lead (final URL, title, main heading), observed by
the runner on request, so expected results don't have to be guessed.

Revision ID: d5f2b8c3e461
Revises: c4e7a1d9b250
Create Date: 2026-12-15 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd5f2b8c3e461'
down_revision: Union[str, Sequence[str], None] = 'c4e7a1d9b250'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('Snapshot', schema=None) as batch_op:
        batch_op.add_column(sa.Column('link_destinations', sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('Snapshot', schema=None) as batch_op:
        batch_op.drop_column('link_destinations')
