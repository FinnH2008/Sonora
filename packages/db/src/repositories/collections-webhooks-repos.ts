import {
  type Collection,
  type CollectionDetailItem,
  type CollectionDetailResponse,
  type CollectionItem,
  DatabaseError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type Webhook,
  type WebhookEventType,
  WebhookEventTypeSchema,
} from '@sonora/core';
import { createStatementCache, type SqliteDatabase } from '../index.js';
import type { createCatalogAndPlaylistRepositories } from './catalog-playlist-repos.js';
import {
  type AddCollectionItemInput,
  type CollectionItemRow,
  type CollectionRow,
  type CreateCollectionInput,
  type CreateWebhookInput,
  generateId,
  mapCollectionItemRow,
  mapCollectionRow,
  mapWebhookRow,
  nowIso,
  type UpdateCollectionInput,
  type UpdateWebhookInput,
  type WebhookRow,
} from './shared.js';

type CatalogRepo = ReturnType<
  typeof createCatalogAndPlaylistRepositories
>['catalog'];

function validateWebhookEvents(
  events: readonly WebhookEventType[],
): WebhookEventType[] {
  if (events.length === 0) {
    throw new ValidationError('At least one webhook event type is required');
  }
  const unique: WebhookEventType[] = [];
  const seen = new Set<WebhookEventType>();
  for (const event of events) {
    const parsed = WebhookEventTypeSchema.safeParse(event);
    if (!parsed.success) {
      throw new ValidationError(`Invalid webhook event type: ${String(event)}`);
    }
    if (!seen.has(parsed.data)) {
      seen.add(parsed.data);
      unique.push(parsed.data);
    }
  }
  return unique;
}

export function createCollectionsAndWebhooksRepositories(
  db: SqliteDatabase,
  catalog: CatalogRepo,
) {
  const stmtCache = createStatementCache(db);

  const collections = {
    listAccessible(userId: string): Collection[] {
      const rows = stmtCache
        .prepare<[string], CollectionRow>(
          `SELECT
             c.*,
             COUNT(ci.id) AS item_count
           FROM collections c
           LEFT JOIN collection_items ci ON ci.collection_id = c.id
           WHERE c.owner_user_id = ? OR c.is_public = 1
           GROUP BY c.id
           ORDER BY c.updated_at DESC, c.created_at DESC`,
        )
        .all(userId);
      return rows.map(mapCollectionRow);
    },

    getById(id: string): Collection {
      const row = stmtCache
        .prepare<[string], CollectionRow>(
          `SELECT
             c.*,
             COUNT(ci.id) AS item_count
           FROM collections c
           LEFT JOIN collection_items ci ON ci.collection_id = c.id
           WHERE c.id = ?
           GROUP BY c.id`,
        )
        .get(id);
      if (!row) {
        throw new NotFoundError(`Collection ${id} not found`);
      }
      return mapCollectionRow(row);
    },

    getDetailById(
      id: string,
      requestingUserId: string,
    ): CollectionDetailResponse {
      const collection = this.getById(id);
      if (!collection.isPublic && collection.ownerUserId !== requestingUserId) {
        throw new ForbiddenError(
          'You do not have access to this private collection',
        );
      }

      const itemRows = stmtCache
        .prepare<[string], CollectionItemRow>(
          `SELECT *
           FROM collection_items
           WHERE collection_id = ?
           ORDER BY position ASC, added_at ASC`,
        )
        .all(id);

      const albumIds: string[] = [];
      const artistIds: string[] = [];
      const trackIds: string[] = [];
      for (const row of itemRows) {
        if (row.entity_type === 'album' && row.album_id) {
          albumIds.push(row.album_id);
        } else if (row.entity_type === 'artist' && row.artist_id) {
          artistIds.push(row.artist_id);
        } else if (row.entity_type === 'track' && row.track_id) {
          trackIds.push(row.track_id);
        }
      }

      const albumsById = catalog.getAlbumsByIds(albumIds);
      const artistsById = catalog.getArtistsByIds(artistIds);
      const tracksById = catalog.getActiveEnabledTracksByIds(trackIds);

      const items: CollectionDetailItem[] = itemRows.map((row) => {
        const item = mapCollectionItemRow(row);
        return {
          item,
          album: item.albumId ? (albumsById.get(item.albumId) ?? null) : null,
          artist: item.artistId
            ? (artistsById.get(item.artistId) ?? null)
            : null,
          track: item.trackId ? (tracksById.get(item.trackId) ?? null) : null,
        };
      });

      return {
        collection,
        items,
      };
    },

    create(input: CreateCollectionInput): Collection {
      const cleanName = input.name.trim();
      if (!cleanName) {
        throw new ValidationError('Collection name must not be empty');
      }
      const id = input.id ?? generateId();
      const now = nowIso();
      try {
        stmtCache
          .prepare<
            [
              string,
              string,
              string,
              string | null,
              string | null,
              number,
              string,
              string,
            ]
          >(
            `INSERT INTO collections (
               id, owner_user_id, name, description, cover_art_path, is_public, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            input.ownerUserId,
            cleanName,
            input.description ?? null,
            input.coverArtPath ?? null,
            input.isPublic === false ? 0 : 1,
            now,
            now,
          );
      } catch (err) {
        throw new DatabaseError('Failed to create collection', { cause: err });
      }
      return this.getById(id);
    },

    update(
      id: string,
      userId: string,
      input: UpdateCollectionInput,
    ): Collection {
      const existing = this.getById(id);
      if (existing.ownerUserId !== userId) {
        throw new ForbiddenError(
          'Only the collection owner can update this collection',
        );
      }

      const nextName =
        input.name !== undefined ? input.name.trim() : existing.name;
      if (!nextName) {
        throw new ValidationError('Collection name must not be empty');
      }
      const nextDescription =
        input.description !== undefined
          ? input.description
          : existing.description;
      const nextCoverArtPath =
        input.coverArtPath !== undefined
          ? input.coverArtPath
          : existing.coverArtPath;
      const nextIsPublic =
        input.isPublic !== undefined ? input.isPublic : existing.isPublic;
      const now = nowIso();

      stmtCache
        .prepare<
          [string, string | null, string | null, number, string, string]
        >(
          `UPDATE collections
           SET name = ?,
               description = ?,
               cover_art_path = ?,
               is_public = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(
          nextName,
          nextDescription,
          nextCoverArtPath,
          nextIsPublic ? 1 : 0,
          now,
          id,
        );

      return this.getById(id);
    },

    delete(id: string, userId: string): void {
      const existing = this.getById(id);
      if (existing.ownerUserId !== userId) {
        throw new ForbiddenError(
          'Only the collection owner can delete this collection',
        );
      }
      stmtCache
        .prepare<[string]>('DELETE FROM collections WHERE id = ?')
        .run(id);
    },

    addItem(
      collectionId: string,
      userId: string,
      input: AddCollectionItemInput,
    ): CollectionItem {
      const existing = this.getById(collectionId);
      if (existing.ownerUserId !== userId) {
        throw new ForbiddenError(
          'Only the collection owner can modify collection items',
        );
      }

      if (input.entityType === 'album') {
        catalog.getAlbumById(input.entityId);
      } else if (input.entityType === 'artist') {
        catalog.getArtistById(input.entityId);
      } else {
        catalog.getActiveEnabledTrackById(input.entityId);
      }

      const tx = db.transaction((): CollectionItem => {
        const existingRow =
          input.entityType === 'album'
            ? stmtCache
                .prepare<[string, string], CollectionItemRow>(
                  'SELECT * FROM collection_items WHERE collection_id = ? AND album_id = ?',
                )
                .get(collectionId, input.entityId)
            : input.entityType === 'artist'
              ? stmtCache
                  .prepare<[string, string], CollectionItemRow>(
                    'SELECT * FROM collection_items WHERE collection_id = ? AND artist_id = ?',
                  )
                  .get(collectionId, input.entityId)
              : stmtCache
                  .prepare<[string, string], CollectionItemRow>(
                    'SELECT * FROM collection_items WHERE collection_id = ? AND track_id = ?',
                  )
                  .get(collectionId, input.entityId);

        if (existingRow) {
          return mapCollectionItemRow(existingRow);
        }

        const maxPosRow = stmtCache
          .prepare<[string], { maxPos: number | null }>(
            'SELECT MAX(position) AS maxPos FROM collection_items WHERE collection_id = ?',
          )
          .get(collectionId);
        const nextPosition = (maxPosRow?.maxPos ?? -1) + 1;
        const itemId = generateId();
        const now = nowIso();

        stmtCache
          .prepare<
            [
              string,
              string,
              string,
              string | null,
              string | null,
              string | null,
              number,
              string,
            ]
          >(
            `INSERT INTO collection_items (
               id, collection_id, entity_type, album_id, artist_id, track_id, position, added_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            itemId,
            collectionId,
            input.entityType,
            input.entityType === 'album' ? input.entityId : null,
            input.entityType === 'artist' ? input.entityId : null,
            input.entityType === 'track' ? input.entityId : null,
            nextPosition,
            now,
          );

        stmtCache
          .prepare<[string, string]>(
            'UPDATE collections SET updated_at = ? WHERE id = ?',
          )
          .run(now, collectionId);

        return {
          id: itemId,
          collectionId,
          entityType: input.entityType,
          albumId: input.entityType === 'album' ? input.entityId : null,
          artistId: input.entityType === 'artist' ? input.entityId : null,
          trackId: input.entityType === 'track' ? input.entityId : null,
          position: nextPosition,
          addedAt: now,
        };
      });

      return tx();
    },

    removeItem(collectionId: string, userId: string, itemId: string): void {
      const existing = this.getById(collectionId);
      if (existing.ownerUserId !== userId) {
        throw new ForbiddenError(
          'Only the collection owner can remove collection items',
        );
      }

      const tx = db.transaction(() => {
        const res = stmtCache
          .prepare<[string, string]>(
            'DELETE FROM collection_items WHERE id = ? AND collection_id = ?',
          )
          .run(itemId, collectionId);
        if (res.changes === 0) {
          throw new NotFoundError(`Collection item ${itemId} not found`);
        }

        const remaining = stmtCache
          .prepare<[string], { id: string }>(
            'SELECT id FROM collection_items WHERE collection_id = ? ORDER BY position ASC, added_at ASC',
          )
          .all(collectionId);
        const updatePosStmt = stmtCache.prepare<[number, string]>(
          'UPDATE collection_items SET position = ? WHERE id = ?',
        );
        remaining.forEach((row, index) => {
          updatePosStmt.run(index, row.id);
        });

        stmtCache
          .prepare<[string, string]>(
            'UPDATE collections SET updated_at = ? WHERE id = ?',
          )
          .run(nowIso(), collectionId);
      });

      tx();
    },

    reorderItems(
      collectionId: string,
      userId: string,
      itemIds: string[],
    ): void {
      const existing = this.getById(collectionId);
      if (existing.ownerUserId !== userId) {
        throw new ForbiddenError(
          'Only the collection owner can reorder collection items',
        );
      }

      const tx = db.transaction(() => {
        const rows = stmtCache
          .prepare<[string], { id: string }>(
            'SELECT id FROM collection_items WHERE collection_id = ? ORDER BY position ASC',
          )
          .all(collectionId);

        if (rows.length !== itemIds.length) {
          throw new ValidationError(
            'Reorder item list must match collection item count',
          );
        }

        const existingSet = new Set(rows.map((r) => r.id));
        const seen = new Set<string>();
        for (const itemId of itemIds) {
          if (!existingSet.has(itemId) || seen.has(itemId)) {
            throw new ValidationError(
              `Item ${itemId} does not belong to collection ${collectionId}`,
            );
          }
          seen.add(itemId);
        }

        const updatePosStmt = stmtCache.prepare<[number, string, string]>(
          'UPDATE collection_items SET position = ? WHERE id = ? AND collection_id = ?',
        );
        itemIds.forEach((itemId, index) => {
          updatePosStmt.run(index, itemId, collectionId);
        });

        stmtCache
          .prepare<[string, string]>(
            'UPDATE collections SET updated_at = ? WHERE id = ?',
          )
          .run(nowIso(), collectionId);
      });

      tx();
    },
  };

  const webhooks = {
    listAll(): Webhook[] {
      const rows = stmtCache
        .prepare<[], WebhookRow>(
          'SELECT * FROM webhooks ORDER BY created_at DESC',
        )
        .all();
      return rows.map(mapWebhookRow);
    },

    listEnabledForEvent(event: WebhookEventType): Webhook[] {
      const rows = stmtCache
        .prepare<[], WebhookRow>(
          'SELECT * FROM webhooks WHERE is_enabled = 1 ORDER BY created_at ASC',
        )
        .all();
      return rows
        .map(mapWebhookRow)
        .filter((hook) => hook.events.includes(event));
    },

    listEnabledWithSecretsForEvent(
      event: WebhookEventType,
    ): Array<{ webhook: Webhook; secret: string | null }> {
      const rows = stmtCache
        .prepare<[], WebhookRow>(
          'SELECT * FROM webhooks WHERE is_enabled = 1 ORDER BY created_at ASC',
        )
        .all();
      const result: Array<{ webhook: Webhook; secret: string | null }> = [];
      for (const row of rows) {
        const webhook = mapWebhookRow(row);
        if (webhook.events.includes(event)) {
          result.push({
            webhook,
            secret: row.secret && row.secret.length > 0 ? row.secret : null,
          });
        }
      }
      return result;
    },

    getById(id: string): Webhook {
      const row = stmtCache
        .prepare<[string], WebhookRow>('SELECT * FROM webhooks WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`Webhook ${id} not found`);
      }
      return mapWebhookRow(row);
    },

    getSecretById(id: string): string | null {
      const row = stmtCache
        .prepare<[string], { secret: string | null }>(
          'SELECT secret FROM webhooks WHERE id = ?',
        )
        .get(id);
      if (!row) {
        throw new NotFoundError(`Webhook ${id} not found`);
      }
      return row.secret && row.secret.length > 0 ? row.secret : null;
    },

    create(input: CreateWebhookInput): Webhook {
      const cleanName = input.name.trim();
      const cleanUrl = input.url.trim();
      if (!cleanName) {
        throw new ValidationError('Webhook name must not be empty');
      }
      if (!cleanUrl) {
        throw new ValidationError('Webhook URL must not be empty');
      }
      const events = validateWebhookEvents(input.events);
      const secret = input.secret?.trim() ? input.secret.trim() : null;
      const id = input.id ?? generateId();
      const now = nowIso();

      try {
        stmtCache
          .prepare<
            [
              string,
              string,
              string,
              string | null,
              string,
              number,
              string | null,
              string,
              string,
            ]
          >(
            `INSERT INTO webhooks (
               id, name, url, secret, events_json, is_enabled, created_by_user_id, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            cleanName,
            cleanUrl,
            secret,
            JSON.stringify(events),
            input.isEnabled === false ? 0 : 1,
            input.createdByUserId ?? null,
            now,
            now,
          );
      } catch (err) {
        throw new DatabaseError('Failed to create webhook', { cause: err });
      }
      return this.getById(id);
    },

    update(id: string, input: UpdateWebhookInput): Webhook {
      const existingRow = stmtCache
        .prepare<[string], WebhookRow>('SELECT * FROM webhooks WHERE id = ?')
        .get(id);
      if (!existingRow) {
        throw new NotFoundError(`Webhook ${id} not found`);
      }

      const nextName =
        input.name !== undefined ? input.name.trim() : existingRow.name;
      if (!nextName) {
        throw new ValidationError('Webhook name must not be empty');
      }
      const nextUrl =
        input.url !== undefined ? input.url.trim() : existingRow.url;
      if (!nextUrl) {
        throw new ValidationError('Webhook URL must not be empty');
      }
      const nextSecret =
        input.secret === undefined
          ? existingRow.secret
          : input.secret && input.secret.trim().length > 0
            ? input.secret.trim()
            : null;
      const nextEventsJson =
        input.events !== undefined
          ? JSON.stringify(validateWebhookEvents(input.events))
          : existingRow.events_json;
      const nextIsEnabled =
        input.isEnabled !== undefined
          ? input.isEnabled
            ? 1
            : 0
          : existingRow.is_enabled;
      const now = nowIso();

      stmtCache
        .prepare<
          [string, string, string | null, string, number, string, string]
        >(
          `UPDATE webhooks
           SET name = ?,
               url = ?,
               secret = ?,
               events_json = ?,
               is_enabled = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(
          nextName,
          nextUrl,
          nextSecret,
          nextEventsJson,
          nextIsEnabled,
          now,
          id,
        );

      return this.getById(id);
    },

    delete(id: string): void {
      const res = stmtCache
        .prepare<[string]>('DELETE FROM webhooks WHERE id = ?')
        .run(id);
      if (res.changes === 0) {
        throw new NotFoundError(`Webhook ${id} not found`);
      }
    },

    recordDelivery(
      id: string,
      statusCode: number | null,
      error: string | null,
    ): void {
      const now = nowIso();
      stmtCache
        .prepare<[number | null, string | null, string, string, string]>(
          `UPDATE webhooks
           SET last_status_code = ?,
               last_error = ?,
               last_delivered_at = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(statusCode, error ? error.slice(0, 1000) : null, now, now, id);
    },
  };

  return {
    collections,
    webhooks,
  };
}
