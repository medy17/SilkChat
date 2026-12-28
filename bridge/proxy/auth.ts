import { createHash, timingSafeEqual } from "node:crypto"

export const isSame = (left: string, right: string) => {
    const digest = (value: string) => createHash("sha256").update(value).digest()
    return timingSafeEqual(digest(left), digest(right))
}
