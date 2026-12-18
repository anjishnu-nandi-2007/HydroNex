from pydantic import BaseModel, Field, field_validator


class InquiryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    email: str = Field(
        min_length=3,
        max_length=254,
        pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$",
    )
    organization: str | None = Field(default=None, max_length=200)
    topic: str = Field(min_length=1, max_length=160)
    message: str = Field(min_length=10, max_length=10000)

    @field_validator("name", "email", "topic", "message")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("This field must not be blank")
        return trimmed

    @field_validator("organization")
    @classmethod
    def trim_optional_organization(cls, value: str | None) -> str | None:
        trimmed = value.strip() if value is not None else None
        return trimmed or None
