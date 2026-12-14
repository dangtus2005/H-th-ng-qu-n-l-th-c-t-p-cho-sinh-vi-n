import type { PoolClient } from 'pg';
import { pool } from '../../config/db';

// Use the same campaign lock as confirmation and publication. A busy campaign
// is retried on the next tick. Only rows transitioned by this statement are audited.
export async function expireOffers(
  db: Pick<PoolClient, 'query'> = pool,
  campaignId: string | null = null,
  actor?: { id: string; role: string; ip?: string },
) {
  const { rows } = await db.query<{ expired: number }>(
    `WITH due AS (
    SELECT c.id FROM campaigns c
    WHERE ($1::uuid IS NULL OR c.id=$1)
      AND EXISTS (
        SELECT FROM matching_offers o JOIN matching_runs r ON r.id=o.run_id
        WHERE o.campaign_id=c.id AND o.status='PENDING'
          AND (r.config->>'confirm_until')::timestamptz<=statement_timestamp()
      )
    FOR UPDATE OF c SKIP LOCKED
  ), expired AS (
    UPDATE matching_offers o SET status='EXPIRED',responded_at=clock_timestamp(),responded_by=$2
    FROM due JOIN matching_runs r ON r.campaign_id=due.id
    WHERE o.run_id=r.id AND o.campaign_id=due.id AND o.status='PENDING'
      AND (r.config->>'confirm_until')::timestamptz<=statement_timestamp()
    RETURNING o.campaign_id
  ), logged AS (
    INSERT INTO audit_logs(actor_id,actor_role,action,entity_table,entity_id,new_values,ip_address)
    SELECT $2,$3,'EXPIRE_MATCH_RESULTS','campaigns',campaign_id,
      jsonb_build_object('expired',count(*),'automatic',$2::uuid IS NULL),$4
    FROM expired GROUP BY campaign_id
  ) SELECT count(*)::int AS expired FROM expired`,
    [campaignId, actor?.id ?? null, actor?.role ?? null, actor?.ip ?? null],
  );
  return rows[0]!.expired;
}
