"""testcase declined_at

Lets the tester decline a proposed test case (approved_at is Gate 1).

Revision ID: c4e7a1d9b250
Revises: 8b2d4e6f1a23
Create Date: 2026-11-20 21:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c4e7a1d9b250'
down_revision: Union[str, Sequence[str], None] = '8b2d4e6f1a23'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('TestCase', schema=None) as batch_op:
        batch_op.add_column(sa.Column('declined_at', sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('TestCase', schema=None) as batch_op:
        batch_op.drop_column('declined_at')
