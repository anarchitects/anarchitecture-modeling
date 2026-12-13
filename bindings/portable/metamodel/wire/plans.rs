use super::*;

impl Wire for PropertySubject {
    fn read(v: &Value) -> Read<Self> {
        match ModelEntityReference::read(v)? {
            ModelEntityReference::Element(r) => Ok(Self::Element(r)),
            ModelEntityReference::Member(r) => Ok(Self::Member(r)),
            _ => Err(invalid("expected property subject")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Element(r) => r.write(),
            Self::Member(r) => r.write(),
        }
    }
}
impl Wire for PropertyState {
    fn read(v: &Value) -> Read<Self> {
        Ok(if field(v, "present")? {
            Self::Present(field(v, "value")?)
        } else {
            Self::Absent
        })
    }
    fn write(&self) -> Value {
        match self {
            Self::Absent => json!({"present":false}),
            Self::Present(v) => json!({"present":true,"value":v.write()}),
        }
    }
}
// Each variant carries a discriminant and a fixed set of fields on the wire.
macro_rules! variants {
    ($ty:ty, $($tag:literal => $variant:ident { $($f:ident : $key:literal),+ }),+ $(,)?)=>{
        impl Wire for $ty {
            fn read(v:&Value)->Read<Self> {
                match v["kind"].as_str() {
                    $(Some($tag)=>Ok(Self::$variant { $($f:field(v,$key)?),+ }),)+
                    _=>Err(invalid(concat!("unknown ",stringify!($ty)," kind"))),
                }
            }
            fn write(&self)->Value {
                match self {$(Self::$variant { $($f),+ }=>json!({"kind":$tag,$($key:$f.write()),+}),)+}
            }
        }
    }
}
variants!(ModelChange,
    "add-member"=>AddMember{member:"member"},
    "update-member"=>UpdateMember{expected:"expected",member:"member"},
    "set-property"=>SetProperty{subject:"subject",property:"property",expected:"expected",value:"value"});
variants!(InverseModelChange,
    "remove-added-member"=>RemoveAddedMember{id:"id",expected:"expected"},
    "restore-member"=>RestoreMember{expected:"expected",value:"value"},
    "restore-property"=>RestoreProperty{subject:"subject",property:"property",expected:"expected",value:"value"});
record!(ChangeSource,{id:"id",revision:"revision"});
record!(GenerationOrigin,{pack:"pack",rule:"rule"},tag "generated");
impl Wire for ChangeOrigin {
    fn read(v: &Value) -> Read<Self> {
        match v["kind"].as_str() {
            Some("generated") => Ok(Self::Generated(GenerationOrigin::read(v)?)),
            Some("authored") => Ok(Self::Authored {
                actor: field(v, "actor")?,
            }),
            _ => Err(invalid("unknown change origin")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Generated(g) => g.write(),
            Self::Authored { actor } => json!({"kind":"authored","actor":actor}),
        }
    }
}
record!(MemberTemplate,{key:"key",member_type:"type",name:"name",properties:"properties"});
impl Wire for DefaultRule {
    fn read(v: &Value) -> Read<Self> {
        Ok(Self {
            origin: GenerationOrigin {
                pack: field(v, "pack")?,
                rule: field(v, "rule")?,
            },
            subject_type: field(v, "subjectType")?,
            depends_on: field(v, "dependsOn")?,
            conflicts: field(v, "conflicts")?,
            property_defaults: field(v, "propertyDefaults")?,
            members: field(v, "members")?,
        })
    }
    fn write(&self) -> Value {
        json!({"pack":self.origin.pack.write(),"rule":self.origin.rule.write(),"subjectType":self.subject_type.write(),"dependsOn":self.depends_on,"conflicts":self.conflicts,"propertyDefaults":self.property_defaults,"members":self.members.write()})
    }
}
impl Wire for ChangeTarget {
    fn read(v: &Value) -> Read<Self> {
        match v["kind"].as_str() {
            Some("member") => Ok(Self::Member(field(v, "id")?)),
            Some("property") => Ok(Self::Property {
                subject: field(v, "subject")?,
                property: field(v, "property")?,
            }),
            _ => Err(invalid("unknown change target")),
        }
    }
    fn write(&self) -> Value {
        match self {
            Self::Member(id) => json!({"kind":"member","id":id.write()}),
            Self::Property { subject, property } => {
                json!({"kind":"property","subject":subject.write(),"property":property})
            }
        }
    }
}
impl Wire for ChangeSnapshot {
    fn read(v: &Value) -> Read<Self> {
        Ok(if !field::<bool>(v, "present")? {
            Self::Absent
        } else if v["value"].get("kind").is_some() {
            Self::Property(field(v, "value")?)
        } else {
            Self::Member(field(v, "value")?)
        })
    }
    fn write(&self) -> Value {
        match self {
            Self::Absent => json!({"present":false}),
            Self::Member(m) => json!({"present":true,"value":m.write()}),
            Self::Property(v) => json!({"present":true,"value":v.write()}),
        }
    }
}
record!(GeneratedBaseline,{target:"target",snapshot:"snapshot",origin:"origin",source:"source"});
record!(BaselineUpdate,{next:"next"},optional{expected:"expected"});
record!(PlannedChange,{change:"change",origin:"origin"});
record!(ChangePlan,{id:"id",model_id:"modelId",expected_revision:"expectedRevision",next_revision:"nextRevision",source:"source",rules:"rules",operations:"operations",baseline_updates:"baselineUpdates"});
record!(AppliedChangeRecord,{plan:"plan",inverse:"inverse",before_revision:"beforeRevision",after_revision:"afterRevision"});

record!(ChangeState, {model:"model",applied:"applied",baselines:"baselines"});
enumeration!(GenerationDecision, "add"=>Add,"update"=>Update,"unchanged"=>Unchanged,"converged"=>Converged,"preserve-authored"=>PreserveAuthored,"preserve-override"=>PreserveOverride,"conflict"=>Conflict);
record!(GenerationComparison,{target:"target",current:"current",proposed:"proposed",decision:"decision"}, optional{baseline:"baseline"});
