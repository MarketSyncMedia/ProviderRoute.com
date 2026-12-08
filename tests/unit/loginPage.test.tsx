import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoginPage from '../../src/pages/auth/LoginPage'
import { signIn } from '../../src/hooks/useAuth'

/**
 * The sign-in form is the app's one use of @hookform/resolvers, so this is what
 * catches an upgrade that stops the schema from being applied.
 */

vi.mock('../../src/hooks/useAuth', () => ({
  getSession: vi.fn(async () => null),
  signIn: vi.fn(async () => ({ error: 'Invalid login credentials' })),
}))

function renderPage() {
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  )
  return userEvent.setup()
}

const submit = () => screen.getByRole('button', { name: /sign in/i })

beforeEach(() => vi.mocked(signIn).mockClear())

describe('sign-in form validation', () => {
  it('names both missing fields and does not try to sign in', async () => {
    const user = renderPage()
    await user.click(submit())

    expect(await screen.findByText('Email is required')).toBeInTheDocument()
    expect(screen.getByText('Password is required')).toBeInTheDocument()
    expect(signIn).not.toHaveBeenCalled()
  })

  it('rejects a malformed email', async () => {
    const user = renderPage()
    await user.type(screen.getByLabelText(/email/i), 'not-an-email')
    await user.type(screen.getByLabelText(/password/i), 'unit-test-password')
    await user.click(submit())

    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument()
    expect(signIn).not.toHaveBeenCalled()
  })

  it('passes valid values to sign-in and shows what it returns', async () => {
    const user = renderPage()
    await user.type(screen.getByLabelText(/email/i), 'someone@example.com')
    await user.type(screen.getByLabelText(/password/i), 'unit-test-password')
    await user.click(submit())

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid login credentials')
    expect(signIn).toHaveBeenCalledWith('someone@example.com', 'unit-test-password')
  })
})
