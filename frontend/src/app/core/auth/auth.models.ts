export interface Credentials {
  email: string;
  password: string;
}

// What AuthService returns from login / register / refresh.
// The refresh token is NOT here: it arrives as an HttpOnly cookie the browser stores itself.
export interface TokenResponse {
  accessToken: string;
  expiresAt: string;
}

export interface CurrentUser {
  id: string;
  email: string;
  expiresAt: Date;
}
