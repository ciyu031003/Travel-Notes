import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ok, unauthorized, ApiError } from '@/lib/api-response'
import { withAuth, parseBody } from '@/lib/api/handler'
import { AccountDeletionError, deleteMyAccount } from '@/lib/modules/account/account-deletion.service'

export const dynamic = 'force-dynamic'

const DeleteSchema = z.object({
  password: z.string().min(1).max(200),
  confirm: z.literal('注销'),
})

export const DELETE = withAuth(async (request: NextRequest, ctx) => {
  if (!ctx.userId) return unauthorized()
  const body = await parseBody(request, DeleteSchema)
  try {
    await deleteMyAccount(ctx.userId, body.password)
    return ok({ deleted: true })
  } catch (error) {
    if (error instanceof AccountDeletionError) {
      throw new ApiError('ACCOUNT_DELETE_REJECTED', error.message, 400)
    }
    throw error
  }
})
