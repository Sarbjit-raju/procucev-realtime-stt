from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class TranscriptionBase(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = ""
    language: str | None = Field(default=None, max_length=16)
    duration_seconds: float = Field(default=0.0, ge=0)


class TranscriptionCreate(TranscriptionBase):
    pass


class TranscriptionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = None
    language: str | None = Field(default=None, max_length=16)
    duration_seconds: float | None = Field(default=None, ge=0)


class TranscriptionOut(TranscriptionBase):
    id: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TranscriptionList(BaseModel):
    items: list[TranscriptionOut]
    total: int
