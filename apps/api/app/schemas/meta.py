from pydantic import BaseModel


class PersonaMeta(BaseModel):
    slug: str
    name: str
    blurb: str
    emoji: str


class PersonasResponse(BaseModel):
    personas: list[PersonaMeta]

