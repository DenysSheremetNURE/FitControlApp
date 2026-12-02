from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str

    jwks_url: str = "http://auth-service:8080/.well-known/jwks.json"
    jwt_issuer: str
    jwt_audience: str

    rabbitmq_url: str | None = None

    # POST /analytics/dev/meals writes stats directly, bypassing meal plans. Test data only, off by default.
    enable_dev_endpoints: bool = False


settings = Settings()