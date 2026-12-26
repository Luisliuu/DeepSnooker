// Optional CPython accelerator. Strict floating point, no contraction.
// The Python solver still supplies the exact motion bounds and impulses.
#define PY_SSIZE_T_CLEAN
#include <Python.h>
#include <math.h>

#define MAX_BALLS 22
static inline double number(PyObject *v) {
    if (PyFloat_Check(v)) return PyFloat_AS_DOUBLE(v);
    if (PyLong_CheckExact(v)) return PyLong_AsDouble(v);
    PyErr_SetString(PyExc_TypeError,"Solver requires numeric state");
    return 0.;
}
static inline int valid_state(PyObject *s) {
    return PyTuple_CheckExact(s) && PyTuple_GET_SIZE(s)==9;
}
#define AT(s,i) number(PyTuple_GET_ITEM(s,i))

// Use Python's existing travel bounds verbatim. The traversal order must
// equal sorted(moving) followed by the original ball order.
static PyObject *pairs(PyObject *self, PyObject *args) {
    PyObject *balls,*bounds;
    double diameter,skin,radius;
    if (!PyArg_ParseTuple(args,"O!O!ddd",&PyList_Type,&balls,&PyDict_Type,&bounds,
                         &diameter,&skin,&radius)) return NULL;
    Py_ssize_t n=PyList_GET_SIZE(balls);
    if (n>MAX_BALLS) Py_RETURN_NOTIMPLEMENTED;
    double x[MAX_BALLS],y[MAX_BALLS],span[MAX_BALLS]={0};
    int moving[MAX_BALLS]={0},out[MAX_BALLS],still[MAX_BALLS];
    Py_ssize_t pos=0;
    PyObject *key,*value;
    while (PyDict_Next(bounds,&pos,&key,&value)) {
        if (!PyLong_CheckExact(key)) Py_RETURN_NOTIMPLEMENTED;
        long i=PyLong_AsLong(key);
        if (PyErr_Occurred()) return NULL;
        if (i<0 || i>=n) Py_RETURN_NOTIMPLEMENTED;
        span[i]=number(value);
        moving[i]=1;
    }
    for (int i=0;i<n;i++) {
        PyObject *s=PyList_GET_ITEM(balls,i);
        if (!valid_state(s)) Py_RETURN_NOTIMPLEMENTED;
        x[i]=AT(s,0); y[i]=AT(s,1);
        out[i]=AT(s,2)<=-radius;
        still[i]=!AT(s,3)&&!AT(s,4)&&!AT(s,5)&&!AT(s,6)&&!AT(s,7);
    }
    if (PyErr_Occurred()) return NULL;
    PyObject *result=PyList_New(0);
    if (!result) return NULL;
    for (int i=0;i<n;i++) if (moving[i]) {
        for (int j=0;j<n;j++) {
            if (i==j || (j<i && moving[j]) || out[j] || (still[i] && still[j])) continue;
            double limit=diameter+span[i]+span[j]+skin;
            double dx=x[j]-x[i],dy=y[j]-y[i];
            if (fabs(dx)>limit||fabs(dy)>limit||dx*dx+dy*dy>limit*limit) continue;
            PyObject *item=Py_BuildValue("(ii)",i,j);
            if (!item || PyList_Append(result,item)<0) {
                Py_XDECREF(item);
                Py_DECREF(result);
                return NULL;
            }
            Py_DECREF(item);
        }
    }
    return result;
}

// Pack the existing doubles without resampling. Identical sleeping-state
// objects can reuse the last sample without converting another nine floats.
static PyObject *dense(PyObject *self, PyObject *rows) {
    if (!PyList_CheckExact(rows)) Py_RETURN_NOTIMPLEMENTED;
    Py_ssize_t count=PyList_GET_SIZE(rows);
    if (!count || count>30001) Py_RETURN_NOTIMPLEMENTED;
    PyObject *first=PyList_GET_ITEM(rows,0);
    if (!PyTuple_CheckExact(first)) Py_RETURN_NOTIMPLEMENTED;
    Py_ssize_t n=PyTuple_GET_SIZE(first);
    if (!n || n>MAX_BALLS) Py_RETURN_NOTIMPLEMENTED;
    PyObject *raw=PyByteArray_FromStringAndSize(NULL,count*n*9*sizeof(double));
    if (!raw) return NULL;
    char *dst=PyByteArray_AS_STRING(raw);
    PyObject *prev[MAX_BALLS]={0};
    double samples[MAX_BALLS][9];
    for (Py_ssize_t k=0;k<count;k++) {
        PyObject *row=PyList_GET_ITEM(rows,k);
        if (!PyTuple_CheckExact(row) || PyTuple_GET_SIZE(row)!=n) goto skip;
        for (int i=0;i<n;i++) {
            PyObject *s=PyTuple_GET_ITEM(row,i);
            if (s==prev[i]) continue;
            if (!valid_state(s)) goto skip;
            for (int j=0;j<9;j++) {
                PyObject *v=PyTuple_GET_ITEM(s,j);
                if (!PyFloat_CheckExact(v)) goto skip;
                samples[i][j]=PyFloat_AS_DOUBLE(v);
            }
            prev[i]=s;
        }
        memcpy(dst+k*n*sizeof(*samples),samples,n*sizeof(*samples));
    }
    return raw;
skip:
    Py_DECREF(raw);
    Py_RETURN_NOTIMPLEMENTED;
}

// The ball state is immutable and the controller passes math.hypot so
// comparisons retain CPython's correctly compensated length computation.
static double length2(PyObject *hypot_fn, double a, double b) {
    PyObject *x=PyFloat_FromDouble(a), *y=PyFloat_FromDouble(b);
    if (!x || !y) { Py_XDECREF(x); Py_XDECREF(y); return -1; }
    PyObject *r=PyObject_CallFunctionObjArgs(hypot_fn,x,y,NULL);
    Py_DECREF(x); Py_DECREF(y);
    if (!r) return -1;
    double v=PyFloat_AsDouble(r);
    Py_DECREF(r);
    return v;
}
static PyObject *ground(PyObject *self,PyObject *args) {
    PyObject *s,*hyp;
    double dt,brake,spin,slide;
    if (!PyArg_ParseTuple(args,"OddddO",&s,&dt,&brake,&spin,&slide,&hyp)) return NULL;
    if (!valid_state(s) || brake<=0 || slide<=0) Py_RETURN_NOTIMPLEMENTED;
    double x=AT(s,0),y=AT(s,1),vx=AT(s,3),vy=AT(s,4);
    double bx=AT(s,6),by=AT(s,7),w=AT(s,8);
    if (PyErr_Occurred()) return NULL;
    w=copysign(fmax(0.,fabs(w)-spin*dt),w);
    double u=vx-bx,v=vy-by;
    if (u || v) {
        double slip=length2(hyp,u,v);
        if (PyErr_Occurred()) return NULL;
        double h=fmin(dt,slip/(3.5*slide)),scale=slide*h/slip;
        double dx=scale*u,dy=scale*v;
        x+=(vx-.5*dx)*h; y+=(vy-.5*dy)*h;
        vx-=dx; vy-=dy; dt-=h;
        if (dt<=0)
            return Py_BuildValue("(ddddddddd)",x,y,0.,vx,vy,0.,bx+2.5*dx,by+2.5*dy,w);
    }
    if (vx || vy) {
        double speed=length2(hyp,vx,vy);
        if (PyErr_Occurred()) return NULL;
        double h=fmin(dt,speed/brake),k=fmax(0.,1.-dt*brake/speed);
        double travel=.5*(1+k)*h;
        x+=vx*travel; y+=vy*travel; vx*=k; vy*=k;
    }
    return Py_BuildValue("(ddddddddd)",x,y,0.,vx,vy,0.,vx,vy,w);
}

// Intersect the same separating planes as schedule.hybrid, in ball order.
// Never reorder operations or use fused multiply-add in the time bound.
static double bound(double gap,double v,double a,double t) {
    if (gap<=0) return 0.;
    if ((fmax(0.,v)+.5*fmax(0.,a)*t)*t<gap) return t;
    if (!a) return v>0?fmin(t,gap/v):t;
    double d=v*v+2*a*gap;
    if (d<0) return t;
    double root=sqrt(d);
    return fmin(t,v<0?(root-v)/a:2*gap/(root+v));
}
static PyObject *horizon(PyObject *self,PyObject *args) {
    PyObject *states,*acc,*moving;
    double t,D,skin,radius,dt,wall[2];
    if (!PyArg_ParseTuple(args,"O!O!O!ddddddd",&PyList_Type,&states,&PyList_Type,&acc,
            &PyTuple_Type,&moving,&t,&D,&skin,&radius,&dt,&wall[0],&wall[1])) return NULL;
    int n=(int)PyList_GET_SIZE(states);
    if (n<1 || n>MAX_BALLS || PyList_GET_SIZE(acc)!=n || PyTuple_GET_SIZE(moving)>n)
        Py_RETURN_NOTIMPLEMENTED;
    double s[MAX_BALLS][6],a[MAX_BALLS][3];
    int live[MAX_BALLS]={0}, order[MAX_BALLS];
    for (int i=0;i<n;i++) {
        PyObject *p=PyList_GET_ITEM(states,i),*b=PyList_GET_ITEM(acc,i);
        if (!valid_state(p)||!PyTuple_CheckExact(b)||PyTuple_GET_SIZE(b)!=3) Py_RETURN_NOTIMPLEMENTED;
        for (int k=0;k<6;k++) s[i][k]=AT(p,k);
        for (int k=0;k<3;k++) a[i][k]=AT(b,k);
        if (PyErr_Occurred()) return NULL;
    }
    for (int k=0;k<PyTuple_GET_SIZE(moving);k++) {
        if (!PyLong_CheckExact(PyTuple_GET_ITEM(moving,k))) Py_RETURN_NOTIMPLEMENTED;
        long i=PyLong_AsLong(PyTuple_GET_ITEM(moving,k));
        if (PyErr_Occurred()) return NULL;
        if (i<0 || i>=n) Py_RETURN_NOTIMPLEMENTED;
        live[i]=1; order[k]=(int)i;
    }
    for (int k=0;k<PyTuple_GET_SIZE(moving);k++) {
        int i=order[k];
        double *p=s[i];
        for (int axis=0;axis<2;axis++) {
            double u=p[axis+3],b=a[i][axis],x=p[axis];
            double w=wall[axis]-(.5*fabs(b)*dt*dt+skin);
            if (fabs(x)+(fabs(u)+.5*fabs(b)*t)*t>=w) {
                t=bound(w-x,u,b,t);
                t=bound(w+x,-u,-b,t);
            }
        }
        if (t<=2*dt) return PyFloat_FromDouble(0.);
        for (int j=0;j<n;j++) {
            if (i==j || (j<i&&live[j]) || s[j][2]<=-radius) continue;
            double x=s[j][0]-p[0],u=p[3]-s[j][3],ax=a[i][0]-a[j][0];
            if (fabs(x)>D+skin+(fabs(u)+.5*fabs(ax)*t)*t) continue;
            double y=s[j][1]-p[1],v=p[4]-s[j][4],ay=a[i][1]-a[j][1];
            if (fabs(y)>D+skin+(fabs(v)+.5*fabs(ay)*t)*t) continue;
            double z=s[j][2]-p[2],w=p[5]-s[j][5],az=a[i][2]-a[j][2];
            double d=x*x+y*y+z*z,gap=d-(D+skin)*sqrt(d);
            double speed=x*u+y*v+z*w,accel=x*ax+y*ay+z*az;
            if (gap<=0) {
                if (speed<0 && speed+.5*fmax(0.,accel)*t<0 && d>=D*D) continue;
                return PyFloat_FromDouble(0.);
            }
            t=bound(gap,speed,accel,t);
            if (t<=2*dt) return PyFloat_FromDouble(0.);
        }
    }
    return PyFloat_FromDouble(t);
}

static PyMethodDef methods[]={
    {"ground",ground,METH_VARARGS,"Uniform supported motion."},
    {"horizon",horizon,METH_VARARGS,"Bound free motion by the first possible event."},
    {"pairs",pairs,METH_VARARGS,"Conservative collision broad phase."},
    {"dense",dense,METH_O,"Pack unmodified trajectory samples."},
    {NULL,NULL,0,NULL}
};
static struct PyModuleDef module={PyModuleDef_HEAD_INIT,"_fastpairs",NULL,-1,methods};
PyMODINIT_FUNC PyInit__fastpairs(void) { return PyModule_Create(&module); }
