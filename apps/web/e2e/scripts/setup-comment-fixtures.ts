/**
 * REQ-08 / REQ-21: deterministic anonymous comment display prerequisites.
 * Owns only these fixed fixture rows in the disposable GitHub CI database.
 */
import postgres from 'postgres'
import { fromUuid } from '@quackback/ids'
import { assertDesignFixtureEnvironment } from '../utils/design-fixture-guard'

const BOARD_ID = 'ca0ba268-852e-472f-b00f-3f56a950b8c7'
const POST_ID = 'e9331974-ec6e-46f1-a0db-a83e20d34be5'
const SLUG = 'e2e-comment-display'
const TITLE = 'E2E comment display fixture'
const fixtures = [
  {
    id: 'caa816d8-19d2-425c-a376-5e331d739411',
    content: 'Older comment retained for anonymous display checks.',
    createdAt: '2020-01-02T12:00:00.000Z',
  },
  {
    id: '2f743f15-d49d-43b1-b803-2ed4cce3ead6',
    content: 'Newer comment retained for anonymous display checks.',
    createdAt: '2020-01-03T12:00:00.000Z',
  },
] as const

let sql: ReturnType<typeof postgres> | undefined
try {
  const email = process.argv[2]
  if (!email) throw new Error('A seeded fixture author is required')
  // Prove effective loaders and actual job service ownership before connecting.
  await assertDesignFixtureEnvironment()
  sql = postgres(process.env.DATABASE_URL!, { max: 1 })
  const result = await sql.begin(async (tx) => {
    const authors = await tx`
      SELECT p.id, p.display_name AS name FROM principal p JOIN "user" u ON p.user_id = u.id
      WHERE u.email = ${email} ORDER BY p.created_at ASC LIMIT 1`
    if (authors.length !== 1 || !authors[0].name?.trim()) {
      throw new Error('Seeded fixture author is missing')
    }
    const author = authors[0]
    const statuses = await tx`
      SELECT id FROM post_statuses WHERE deleted_at IS NULL
      ORDER BY is_default DESC, position ASC NULLS LAST LIMIT 1`
    if (statuses.length !== 1) throw new Error('A live fixture status is required')
    const access = {
      view: 'anonymous',
      vote: 'authenticated',
      comment: 'authenticated',
      submit: 'authenticated',
      segments: { view: [], vote: [], comment: [], submit: [] },
      moderation: { anonPosts: 'inherit', signedPosts: 'inherit', comments: 'inherit' },
    }
    const boards = await tx`
      INSERT INTO boards (id, slug, name, access, settings)
      VALUES (${BOARD_ID}, ${SLUG}, 'E2E Comment Display', ${tx.json(access)}, ${tx.json({})})
      ON CONFLICT (slug) DO UPDATE
      SET access = EXCLUDED.access, deleted_at = NULL
      WHERE boards.id = ${BOARD_ID}
      RETURNING id`
    if (boards.length !== 1 || boards[0].id !== BOARD_ID) {
      throw new Error('Comment fixture board identity conflict')
    }
    const posts = await tx`
      INSERT INTO posts
        (id, board_id, title, content, status_id, principal_id, vote_count,
         comment_count, moderation_state, created_at, updated_at)
      VALUES (${POST_ID}, ${BOARD_ID}, ${TITLE}, 'Dedicated comment display fixture.',
        ${statuses[0].id}, ${author.id}, 0, 2, 'published',
        '2020-01-01T12:00:00Z', '2020-01-01T12:00:00Z')
      ON CONFLICT (id) DO UPDATE
      SET status_id = EXCLUDED.status_id, comment_count = 2, deleted_at = NULL,
          moderation_state = 'published', is_comments_locked = false
      WHERE posts.board_id = ${BOARD_ID} AND posts.title = ${TITLE}
        AND posts.principal_id = ${author.id}
      RETURNING id`
    if (posts.length !== 1 || posts[0].id !== POST_ID) {
      throw new Error('Comment fixture post identity conflict')
    }
    for (const comment of fixtures) {
      const inserted = await tx`
        INSERT INTO comments
          (id, post_id, principal_id, content, created_at, is_private, moderation_state)
        VALUES (${comment.id}, ${POST_ID}, ${author.id}, ${comment.content},
          ${comment.createdAt}::timestamptz, false, 'published')
        ON CONFLICT (id) DO UPDATE
        SET created_at = EXCLUDED.created_at, deleted_at = NULL,
            moderation_state = 'published', is_private = false
        WHERE comments.post_id = ${POST_ID} AND comments.principal_id = ${author.id}
          AND comments.content = ${comment.content} AND comments.parent_id IS NULL
        RETURNING id`
      if (inserted.length !== 1 || inserted[0].id !== comment.id) {
        throw new Error('Comment fixture row identity conflict')
      }
    }
    // Never delete unknown rows to manufacture a passing count.
    const comments = await tx`SELECT id FROM comments WHERE post_id = ${POST_ID}`
    if (
      comments.length !== fixtures.length ||
      comments.some((row) => !fixtures.some((fixture) => fixture.id === row.id))
    ) {
      throw new Error('Unexpected comment rows on the dedicated fixture post')
    }
    return {
      slug: SLUG,
      postId: fromUuid('post', POST_ID),
      authorName: author.name as string,
      comments: fixtures.map((comment) => ({
        ...comment,
        id: fromUuid('comment', comment.id),
      })),
    }
  })
  console.log(JSON.stringify(result))
} catch {
  // SQL errors may include parameters; retain failure without exposing them.
  console.error('Isolated comment display fixture failed')
  process.exitCode = 1
} finally {
  await sql?.end()
}
