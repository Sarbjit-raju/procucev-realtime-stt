from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..models import Transcription
from ..schemas import (
    TranscriptionCreate,
    TranscriptionList,
    TranscriptionOut,
    TranscriptionUpdate,
)

router = APIRouter(prefix="/api/transcriptions", tags=["transcriptions"])


@router.get("", response_model=TranscriptionList)
async def list_transcriptions(
    search: str = Query(default="", max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> TranscriptionList:
    query = select(Transcription)
    count_query = select(func.count()).select_from(Transcription)
    if search:
        pattern = f"%{search}%"
        condition = Transcription.title.ilike(pattern) | Transcription.content.ilike(pattern)
        query = query.where(condition)
        count_query = count_query.where(condition)

    total = (await db.execute(count_query)).scalar_one()
    result = await db.execute(
        query.order_by(Transcription.created_at.desc()).limit(limit).offset(offset)
    )
    items = [TranscriptionOut.model_validate(t) for t in result.scalars().all()]
    return TranscriptionList(items=items, total=total)


@router.post("", response_model=TranscriptionOut, status_code=status.HTTP_201_CREATED)
async def create_transcription(
    payload: TranscriptionCreate, db: AsyncSession = Depends(get_db)
) -> TranscriptionOut:
    transcription = Transcription(**payload.model_dump())
    db.add(transcription)
    await db.commit()
    await db.refresh(transcription)
    return TranscriptionOut.model_validate(transcription)


@router.get("/{transcription_id}", response_model=TranscriptionOut)
async def get_transcription(
    transcription_id: str, db: AsyncSession = Depends(get_db)
) -> TranscriptionOut:
    transcription = await db.get(Transcription, transcription_id)
    if transcription is None:
        raise HTTPException(status_code=404, detail="Transcription not found")
    return TranscriptionOut.model_validate(transcription)


@router.patch("/{transcription_id}", response_model=TranscriptionOut)
async def update_transcription(
    transcription_id: str,
    payload: TranscriptionUpdate,
    db: AsyncSession = Depends(get_db),
) -> TranscriptionOut:
    transcription = await db.get(Transcription, transcription_id)
    if transcription is None:
        raise HTTPException(status_code=404, detail="Transcription not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(transcription, field, value)
    await db.commit()
    await db.refresh(transcription)
    return TranscriptionOut.model_validate(transcription)


@router.delete("/{transcription_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_transcription(
    transcription_id: str, db: AsyncSession = Depends(get_db)
) -> Response:
    transcription = await db.get(Transcription, transcription_id)
    if transcription is None:
        raise HTTPException(status_code=404, detail="Transcription not found")
    await db.delete(transcription)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def clear_transcriptions(db: AsyncSession = Depends(get_db)) -> Response:
    await db.execute(delete(Transcription))
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
